import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import express from "express";
import type { BackupPayload } from "../../services/config/backup-schema.js";

test("admin import replaces configuration atomically and refreshes the running app", {
  skip: process.env.RUN_CONFIG_IMPORT_TESTS !== "true",
}, async t => {
  assert.ok(process.env.TEST_DATABASE_URL);
  assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
  const directory = await mkdtemp(join(tmpdir(), "config-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "default-config.json");
  const defaults: BackupPayload = JSON.parse(await readFile("config/default-config.json", "utf8"));
  defaults.settings.ordlista = [];
  const original = JSON.stringify(defaults);
  await writeFile(path, original);
  process.env.DEFAULT_CONFIG_JSON_PATH = path;
  process.env.ADMIN_API_KEY = "admin-key-used-only-for-config-tests";
  process.env.CONFIG_MASTER_KEY = "master-key-used-only-for-config-tests";
  process.env.GEMINI_API_KEY = "test-gemini";
  const { getPrismaClient, disconnectPrismaClient } = await import("../../config/database/prisma-client.js");
  const { applyDefaultConfigIfDatabaseEmpty } = await import("../../services/config/default-config-bootstrap-service.js");
  const { default: config } = await import("../../services/config/config-service.js");
  const { getDefaultConfig } = await import("../../config/default-config-loader.js");
  const { loadAiConfig } = await import("../../config/ai/resolved-ai-config.js");
  const { defaultProviderSettings } = await import("../../config/ai/provider-registry.js");
  const { default: router } = await import("../../routes/admin.js");
  const { default: adminAuth } = await import("../../auth/admin-routes.js");
  const db = getPrismaClient();
  t.after(disconnectPrismaClient);
  const app = express();
  app.use("/admin", express.json({ limit: "1mb" }), adminAuth, router);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const url = `${origin}/admin/backup`;
  const headers = { authorization: `Bearer ${process.env.ADMIN_API_KEY}`, "content-type": "application/json" };
  const post = (body?: unknown) => fetch(body === undefined ? `${url}/default` : url, {
    method: "POST", headers, body: JSON.stringify(body),
  });
  const backup = async (): Promise<BackupPayload> => {
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  await db.$transaction([
    db.promptTemplate.deleteMany(), db.taskDefinition.deleteMany(), db.globalConfig.deleteMany(),
    db.providerConfig.deleteMany(), db.ordlistaEntry.deleteMany(),
  ]);
  assert.ok((await applyDefaultConfigIfDatabaseEmpty()).applied);
  const initial = await backup();
  const promptCount = await db.promptTemplate.count();
  const first = await post(JSON.parse(original));
  assert.equal(first.status, 200);
  assert.equal((await first.json()).data.imported.ordlistaPreserved, 0);
  assert.deepEqual((await backup()).settings.ordlista, []);
  assert.equal(await db.promptTemplate.count(), promptCount, "unchanged prompts keep their versions");
  assert.deepEqual((await backup()).settings, initial.settings);
  assert.equal((await fetch(`${url}/default`, { method: "POST" })).status, 401);
  const login = await fetch(`${origin}/admin/login`, { method: "POST", headers });
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const browserImport = (origin: string) => fetch(`${url}/default`, { method: "POST", headers: { cookie, origin } });
  assert.equal((await browserImport("https://unrelated.example")).status, 403);
  assert.equal((await browserImport(origin)).status, 200);
  delete process.env.GEMINI_API_KEY;
  assert.equal((await post()).status, 400);
  process.env.GEMINI_API_KEY = "test-gemini";

  const custom = structuredClone(initial);
  custom.settings.global.retryCount = 2;
  custom.settings.global.runtimeSettings = { quality: { temperature: 0.1 } };
  custom.settings.providers.gemini.temperature = 0.4;
  custom.settings.providers.openai = defaultProviderSettings("openai");
  custom.settings.systemPrompts.find(p => p.name === "role")!.content = "Lokal roll";
  custom.settings.targetAudiences[0]!.label = "Lokal målgrupp";
  custom.settings.targetAudiences[0]!.prompt.content = "Lokalt läsprov";
  custom.settings.ordlista.push({ fromWord: "exempel", toWord: "prov" });
  custom.settings.tasks.pop();
  custom.settings.tasks.push({ ...custom.settings.tasks[0]!, key: "egen-nyckel", label: "Lokal uppgift", sortOrder: 500, prompt: { content: "Lokalt" } });
  const result = await post(custom);
  assert.equal(result.status, 200, await result.text());
  assert.equal(await config.getPrompt("role"), "Lokal roll");
  assert.equal(await config.getRetryCount(), 2);
  assert.equal((await config.getProviderConfig("gemini")).temperature, 0.4);
  assert.equal((await loadAiConfig()).qualityTemperature, 0.1);
  assert.equal(await config.getDefaultTargetAudienceLabel(), "Lokal målgrupp");
  assert.match(await config.getPrompt("targetAudience"), /Lokalt läsprov/);
  assert.match(await config.getPrompt("task", { taskKey: "egen-nyckel" }), /Lokalt/);
  assert.equal((await applyDefaultConfigIfDatabaseEmpty()).applied, false);
  const saved = await backup();
  assert.deepEqual(saved.settings.ordlista, custom.settings.ordlista);
  const existingWords = await db.ordlistaEntry.findMany();
  assert.equal(saved.settings.tasks.at(-1)?.key, "egen-nyckel");
  assert.equal(await db.promptTemplate.count(), promptCount + 3);

  await writeFile(path, "{");
  assert.equal((await post()).status, 400);
  assert.equal(getDefaultConfig().settings.global.retryCount, initial.settings.global.retryCount);
  assert.deepEqual((await backup()).settings, saved.settings);
  await writeFile(path, original);
  const invalid = structuredClone(custom);
  invalid.settings.providers.gemini.modelProfile = "unknown";
  assert.equal((await post(invalid)).status, 400);

  // Fail the last write to prove the entire transaction rolls back.
  await db.$executeRaw`ALTER TABLE audit_log ADD CONSTRAINT config_test_failure CHECK (action <> 'backup.import') NOT VALID`;
  try {
    assert.equal((await post()).status, 500);
    config.refresh();
    assert.deepEqual((await backup()).settings, saved.settings);
  } finally {
    await db.$executeRaw`ALTER TABLE audit_log DROP CONSTRAINT config_test_failure`;
  }
  const reloaded = await post();
  assert.equal(reloaded.status, 200);
  const { data } = await reloaded.json();
  assert.equal(data.imported.tasks, initial.settings.tasks.length);
  assert.equal(data.imported.ordlista, 0);
  assert.equal(data.imported.ordlistaPreserved, 1);
  assert.deepEqual(await db.ordlistaEntry.findMany(), existingWords);
  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "backup.import" }, orderBy: { id: "desc" } });
  assert.equal((audit.diff as { source: string }).source, "default");
  assert.deepEqual((await backup()).settings, { ...initial.settings, ordlista: saved.settings.ordlista });
  assert.equal(await db.promptTemplate.count({ where: { name: "task:egen-nyckel", isActive: true } }), 0);
  assert.equal((await loadAiConfig()).qualityTemperature, 0.3);
  assert.equal(await config.getPrompt("role"), initial.settings.systemPrompts.find(p => p.name === "role")!.content);
  assert.equal(await db.promptTemplate.count({ where: { name: "role" } }), 3);
  const emptyFile = await post(initial);
  assert.equal(emptyFile.status, 200);
  assert.equal((await emptyFile.json()).data.imported.ordlistaPreserved, 1);
  assert.deepEqual(await db.ordlistaEntry.findMany(), existingWords);

  const replacement = structuredClone(saved);
  replacement.settings.ordlista = [{ fromWord: "påbörja", toWord: "börja" }];
  const replaced = await post(replacement);
  assert.equal(replaced.status, 200);
  assert.equal((await replaced.json()).data.imported.ordlistaPreserved, 0);
  assert.deepEqual((await backup()).settings.ordlista, replacement.settings.ordlista);
  assert.equal((await post(saved)).status, 200);
  assert.deepEqual((await backup()).settings, saved.settings);
  const withoutKeys = structuredClone(saved);
  for (const task of withoutKeys.settings.tasks) delete task.key;
  assert.equal((await post(withoutKeys)).status, 200);
  assert.deepEqual((await backup()).settings, saved.settings);

  const updated = JSON.parse(original) as BackupPayload;
  updated.settings.global.retryCount = 9;
  updated.settings.ordlista = replacement.settings.ordlista;
  updated.settings.tasks[0]!.prompt.content = "Ändrad uppgift";
  await writeFile(path, JSON.stringify(updated));
  assert.equal((await post()).status, 200);
  assert.equal(await config.getRetryCount(), 9);
  assert.equal(getDefaultConfig().settings.global.retryCount, 9);
  assert.match(await config.getPrompt("task", { taskKey: initial.settings.tasks[0]!.key }), /Ändrad uppgift/);
  assert.equal((await applyDefaultConfigIfDatabaseEmpty()).applied, false);
  const final = await backup();
  assert.equal(final.settings.global.retryCount, 9);
  assert.deepEqual(final.settings.ordlista, replacement.settings.ordlista);
});
