import { createHash } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrismaClient } from "../../config/database/prisma-client.js";
import { getDefaultConfig } from "../../config/default-config-loader.js";
import { createTaskDefinition } from "../tasks/task-catalog-service.js";
import {
  saveTargetAudienceCatalog,
  type TargetAudienceCatalog,
} from "../target-audiences/target-audience-catalog-service.js";

const GLOBAL_CONFIG_KEY = "global";
const TARGET_AUDIENCE_PREFIX = "targetAudience:";
const TASK_PROMPT_PREFIX = "task:";

// Fingerprints of the previous bundled defaults. Leave locally edited prompts alone.
const previousDefaultHashes: Record<string, string> = {
  importantRules: "cee71b1a156eb12db889dcce3522ebd4c354cd246015e6a22692e4636b9822df",
  qualityEvaluation: "266b272638ec946f645d3939ddb5e0c54c92a5f58b24c93d6c12dd02ce625940",
  rewritePlan: "6d75b039e2ff8c4a3672376c4c6f56fbd178f4f97bea0cfa67d219f3ff0936db",
  "task:klarsprak": "d07713bf5579f829df2783dc2bd21b7091bb148bc7735c460b9518db937753fb",
};

export async function refreshKlarsprakDefaults(): Promise<void> {
  const { systemPrompts, tasks } = getDefaultConfig().settings;
  const klarsprak = tasks.find(task => task.label === "Klarspråk");
  const defaults = new Map(systemPrompts.map(({ name, content }) => [name, content]));
  if (klarsprak) defaults.set("task:klarsprak", klarsprak.prompt.content);

  await getPrismaClient().$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE prompt_templates IN SHARE ROW EXCLUSIVE MODE`;
    const active = await tx.promptTemplate.findMany({
      where: { name: { in: Object.keys(previousDefaultHashes) }, isActive: true },
    });
    for (const prompt of active) {
      const replacement = defaults.get(prompt.name);
      if (!replacement || replacement === prompt.content) continue;
      if (createHash("sha256").update(prompt.content).digest("hex") !== previousDefaultHashes[prompt.name]) continue;

      const latest = await tx.promptTemplate.findFirst({
        where: { name: prompt.name },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      if (latest?.version !== prompt.version) continue; // An older version was deliberately reactivated.

      await tx.promptTemplate.update({ where: { id: prompt.id }, data: { isActive: false } });
      await tx.promptTemplate.create({
        data: {
          name: prompt.name,
          content: replacement,
          version: prompt.version + 1,
          isActive: true,
          updatedBy: "startup",
        },
      });
    }

    if (klarsprak?.webSearchMode === "off") {
      await tx.taskDefinition.updateMany({
        where: { key: "klarsprak", webSearchMode: "inherit" },
        data: { webSearchMode: "off" },
      });
    }
  });
}

export interface DefaultConfigBootstrapResult {
  applied: boolean;
  reason: "already-initialized" | "applied";
  promptsCreated: number;
  tasksCreated: number;
  ordlistaCreated: number;
}

function toInputJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function applyDefaultConfigIfDatabaseEmpty(
  actor: string = "startup",
): Promise<DefaultConfigBootstrapResult> {
  const prisma = getPrismaClient();
  const [promptCount, globalCount, providerCount, taskCount, ordlistaCount] =
    await Promise.all([
      prisma.promptTemplate.count(),
      prisma.globalConfig.count(),
      prisma.providerConfig.count(),
      prisma.taskDefinition.count(),
      prisma.ordlistaEntry.count(),
    ]);

  if (promptCount + globalCount + providerCount + taskCount + ordlistaCount > 0) {
    if (!globalCount || !providerCount) {
      throw new Error("Configuration is incomplete. Restore the missing settings from backup; existing data was not changed.");
    }
    return {
      applied: false,
      reason: "already-initialized",
      promptsCreated: 0,
      tasksCreated: 0,
      ordlistaCreated: 0,
    };
  }

  const config = getDefaultConfig();
  const runtimeSettings = config.settings.global.runtimeSettings ?? {};

  const createdTaskKeys: Array<{ key: string; rewritePlanEnabled: boolean; prompt: string }> =
    [];

  await prisma.$transaction(async (tx) => {
    await tx.globalConfig.upsert({
      where: { configKey: GLOBAL_CONFIG_KEY },
      create: {
        configKey: GLOBAL_CONFIG_KEY,
        provider: config.settings.global.provider,
        retryCount: config.settings.global.retryCount,
        rewritePlanTasks: {},
        runtimeSettings: toInputJsonValue(runtimeSettings),
        updatedBy: actor,
      },
      update: {
        provider: config.settings.global.provider,
        retryCount: config.settings.global.retryCount,
        runtimeSettings: toInputJsonValue(runtimeSettings),
        updatedBy: actor,
      },
    });

    await tx.providerConfig.upsert({
      where: { provider: "gemini" },
      create: {
        provider: "gemini",
        modelProfile: config.settings.providers.gemini.modelProfile,
        contextWindow: config.settings.providers.gemini.contextWindow,
        taskModel: config.settings.providers.gemini.taskModel,
        backgroundModel: config.settings.providers.gemini.backgroundModel,
        model: config.settings.providers.gemini.model,
        temperature: config.settings.providers.gemini.temperature,
        maxOutputTokens: config.settings.providers.gemini.maxOutputTokens,
        useWebSearch: config.settings.providers.gemini.useWebSearch,
        useThinking: config.settings.providers.gemini.useThinking,
      },
      update: {
        model: config.settings.providers.gemini.model,
        modelProfile: config.settings.providers.gemini.modelProfile,
        contextWindow: config.settings.providers.gemini.contextWindow,
        taskModel: config.settings.providers.gemini.taskModel,
        backgroundModel: config.settings.providers.gemini.backgroundModel,
        temperature: config.settings.providers.gemini.temperature,
        maxOutputTokens: config.settings.providers.gemini.maxOutputTokens,
        useWebSearch: config.settings.providers.gemini.useWebSearch,
        useThinking: config.settings.providers.gemini.useThinking,
      },
    });
    for (const [provider, settings] of Object.entries(config.settings.providers)) {
      if (provider === "gemini") continue;
      await tx.providerConfig.upsert({ where: { provider }, create: { provider, ...settings }, update: settings });
    }

    for (const taskConfig of config.settings.tasks.sort(
      (a, b) => a.sortOrder - b.sortOrder,
    )) {
      const createdTask = await createTaskDefinition(
        {
          label: taskConfig.label,
          description: taskConfig.description,
          enabled: taskConfig.enabled,
          sortOrder: taskConfig.sortOrder,
          settings: {
            targetAudienceEnabled: taskConfig.targetAudienceEnabled,
            rewritePlanEnabled: taskConfig.rewritePlanEnabled,
            reasoningEnabled: taskConfig.reasoningEnabled,
            webSearchMode: taskConfig.webSearchMode,
          },
        },
        tx,
      );

      createdTaskKeys.push({
        key: createdTask.key,
        rewritePlanEnabled: taskConfig.rewritePlanEnabled,
        prompt: taskConfig.prompt.content,
      });
    }

    const rewritePlanTasks = Object.fromEntries(
      createdTaskKeys.map((task) => [task.key, task.rewritePlanEnabled]),
    );
    await tx.globalConfig.update({
      where: { configKey: GLOBAL_CONFIG_KEY },
      data: {
        rewritePlanTasks,
        updatedBy: actor,
      },
    });

    const promptEntries: Array<{ name: string; content: string }> = [
      ...config.settings.systemPrompts.map((prompt) => ({
        name: prompt.name,
        content: prompt.content,
      })),
      ...config.settings.targetAudiences.map((audience) => ({
        name: `${TARGET_AUDIENCE_PREFIX}${audience.label}`,
        content: audience.prompt.content,
      })),
      ...createdTaskKeys.map((task) => ({
        name: `${TASK_PROMPT_PREFIX}${task.key}`,
        content: task.prompt,
      })),
    ];

    await tx.promptTemplate.createMany({
      data: promptEntries.map((entry) => ({
        name: entry.name,
        content: entry.content,
        version: 1,
        isActive: true,
        updatedBy: actor,
      })),
    });

    if (config.settings.ordlista.length > 0) {
      await tx.ordlistaEntry.createMany({
        data: config.settings.ordlista.map((entry) => ({
          fromWord: entry.fromWord,
          toWord: entry.toWord,
          updatedBy: actor,
        })),
      });
    }

    const catalog: TargetAudienceCatalog = {
      categories: [...config.settings.targetAudienceCategories],
      audiences: config.settings.targetAudiences.map((audience) => ({
        label: audience.label,
        category: audience.category,
        sortOrder: audience.sortOrder,
      })),
    };
    await saveTargetAudienceCatalog(catalog, actor, tx);
  });

  const promptsCreated =
    config.settings.systemPrompts.length +
    config.settings.targetAudiences.length +
    createdTaskKeys.length;

  return {
    applied: true,
    reason: "applied",
    promptsCreated,
    tasksCreated: createdTaskKeys.length,
    ordlistaCreated: config.settings.ordlista.length,
  };
}
