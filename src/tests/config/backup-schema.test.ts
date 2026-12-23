import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateBackupPayload, type BackupPayload } from "../../services/config/backup-schema.js";

const original: BackupPayload = JSON.parse(readFileSync("config/default-config.json", "utf8"));

for (const version of [4, 5, 6]) {
  test(`upgrades v${version} without modifying the source`, () => {
    const backup = {
      ...original, schemaVersion: version,
      settings: {
        ...original.settings,
        global: { ...original.settings.global, provider: "gemini-2.5-flash" },
        tasks: original.settings.tasks.map(task => ({
          ...task, reasoningEnabled: version === 4 ? undefined : false, webSearchMode: undefined,
        })),
      },
    };
    const result = validateBackupPayload(backup);
    assert.ok(result.ok);
    assert.equal(result.upgradedFrom, version);
    assert.equal(result.payload.settings.global.provider, "gemini");
    assert.equal(result.payload.settings.tasks[0]?.webSearchMode, "inherit");
    assert.equal(result.payload.settings.tasks[0]?.reasoningEnabled, version === 4);
    assert.equal(backup.settings.tasks[0]?.webSearchMode, undefined);
  });
}

test("rejects ambiguous prompts, invalid runtime settings and unsupported model limits", () => {
  const { settings } = structuredClone(original);
  settings.tasks[0]!.key = settings.tasks[1]!.key = "same";
  settings.systemPrompts.push({ name: "task:same", content: "conflict" });
  settings.targetAudiences[0]!.category = "Unknown";
  settings.global.runtimeSettings = { aiFallback: { enabled: true, provider: "gemini" }, retry: { providerMaxRetries: -1 } };
  settings.providers.gemini.maxOutputTokens = 999999;
  const result = validateBackupPayload({ ...original, settings });
  assert.ok(!result.ok);
  for (const term of ["duplicated", "reserved", "unknown category", "Fallback", "providerMaxRetries", "Maximum output"]) {
    assert.ok(result.errors.some(error => error.includes(term)), term);
  }
});
