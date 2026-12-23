import { getPrismaClient } from "../../config/database/prisma-client.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { saveTargetAudienceCatalog } from "../target-audiences/target-audience-catalog-service.js";
import { buildUniqueTaskKeysFromLabels } from "../tasks/task-catalog-service.js";
import type { BackupPayload, BackupTaskDefinition } from "./backup-schema.js";

type Transaction = Prisma.TransactionClient;

async function replaceTasks(tx: Transaction, tasks: BackupTaskDefinition[]) {
  const existing = await tx.taskDefinition.findMany({ select: { label: true, key: true } });
  const byLabel = new Map<string, string | undefined>();
  for (const { label, key } of existing) {
    byLabel.set(label, byLabel.has(label) ? undefined : key);
  }
  // Bundled defaults and older exports identify tasks only by label.
  const reserved = new Set(tasks.map(task => task.key));
  const preferred = tasks.map(({ key, label }) => {
    const match = byLabel.get(label);
    return key ?? (reserved.has(match) ? undefined : match);
  });
  const keys = buildUniqueTaskKeysFromLabels(tasks.map(task => task.label), preferred);
  await tx.taskDefinition.deleteMany({ where: { key: { notIn: keys } } });
  const prompts = [];
  const rewritePlanTasks: Record<string, boolean> = {};
  for (const [index, task] of tasks.entries()) {
    const key = keys[index]!;
    const data = {
      label: task.label,
      description: task.description?.trim() || null,
      enabled: task.enabled,
      sortOrder: task.sortOrder,
      targetAudienceEnabled: task.targetAudienceEnabled,
      rewritePlanEnabled: task.rewritePlanEnabled,
      reasoningEnabled: task.reasoningEnabled,
      webSearchMode: task.webSearchMode,
    };
    await tx.taskDefinition.upsert({ where: { key }, create: { key, ...data }, update: data });
    rewritePlanTasks[key] = task.rewritePlanEnabled;
    prompts.push({ name: `task:${key}`, content: task.prompt.content });
  }
  return { prompts, rewritePlanTasks };
}

async function replacePrompts(tx: Transaction, prompts: { name: string; content: string }[], actor: string) {
  const active = await tx.promptTemplate.findMany({
    where: { isActive: true }, select: { name: true, content: true },
  });
  const current = new Map(active.map(p => [p.name, p.content]));
  const unchanged = prompts.filter(p => current.get(p.name) === p.content).map(p => p.name);
  await tx.promptTemplate.updateMany({
    where: { isActive: true, name: { notIn: unchanged } }, data: { isActive: false },
  });
  const changed = prompts.filter(p => current.get(p.name) !== p.content);
  if (!changed.length) return;
  const latest = await tx.promptTemplate.groupBy({
    by: ["name"], where: { name: { in: changed.map(p => p.name) } }, _max: { version: true },
  });
  const versions = new Map(latest.map(p => [p.name, p._max.version]));
  await tx.promptTemplate.createMany({
    data: changed.map(({ name, content }) => ({
      name, content, version: (versions.get(name) ?? 0) + 1, isActive: true, updatedBy: actor,
    })),
  });
}

export async function writeConfiguration(tx: Transaction, { settings }: BackupPayload, actor: string) {
  const { global, providers, tasks, systemPrompts, targetAudiences, targetAudienceCategories, ordlista } = settings;
  const { prompts, rewritePlanTasks } = await replaceTasks(tx, tasks);
  const data = {
    provider: global.provider,
    retryCount: global.retryCount,
    rewritePlanTasks,
    runtimeSettings: (global.runtimeSettings ?? {}) as Prisma.InputJsonObject,
    updatedBy: actor,
  };
  await tx.globalConfig.upsert({
    where: { configKey: "global" }, create: { configKey: "global", ...data }, update: data,
  });
  await tx.providerConfig.deleteMany({ where: { provider: { notIn: Object.keys(providers) } } });
  for (const [provider, model] of Object.entries(providers)) {
    await tx.providerConfig.upsert({ where: { provider }, create: { provider, ...model }, update: model });
  }
  await saveTargetAudienceCatalog({
    categories: targetAudienceCategories,
    audiences: targetAudiences.map(({ label, category, sortOrder }) => ({ label, category, sortOrder })),
  }, actor, tx);
  prompts.push(...systemPrompts, ...targetAudiences.map(({ label, prompt }) => ({
    name: `targetAudience:${label}`, content: prompt.content,
  })));
  await replacePrompts(tx, prompts, actor);
  if (ordlista.length) {
    await tx.ordlistaEntry.deleteMany();
    await tx.ordlistaEntry.createMany({
      data: ordlista.map(({ fromWord, toWord }) => ({ fromWord, toWord, updatedBy: actor })),
    });
  }
  return {
    prompts: prompts.length, systemPrompts: systemPrompts.length, tasks: tasks.length,
    targetAudiences: targetAudiences.length, targetAudienceCategories: targetAudienceCategories.length,
    ordlista: ordlista.length,
    ordlistaPreserved: ordlista.length ? 0 : await tx.ordlistaEntry.count(),
  };
}

export async function importBackupPayload(payload: BackupPayload, actor: string, source: "default" | "file") {
  return getPrismaClient().$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE prompt_templates IN SHARE ROW EXCLUSIVE MODE`;
    const imported = await writeConfiguration(tx, payload, actor);
    const { global, providers } = payload.settings;
    await tx.auditLog.create({
      data: {
        action: "backup.import", actor, entity: "backup", entityId: payload.exportedAt,
        diff: {
          ...imported, source, provider: global.provider, retryCount: global.retryCount,
          geminiModel: providers.gemini.model, useWebSearch: providers.gemini.useWebSearch,
          useThinking: providers.gemini.useThinking,
        },
      },
    });
    return imported;
  });
}
