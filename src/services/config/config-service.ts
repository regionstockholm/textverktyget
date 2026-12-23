import { getPrismaClient } from "../../config/database/prisma-client.js";
import { AI_PROVIDERS, type AIProvider } from "../../config/ai/ai-config.js";
import { defaultProviderSettings, modelCapabilities, type ProviderId, type LlmSettings } from "../../config/ai/provider-registry.js";
import { findModelDefinition } from "../../config/ai/catalog/index.js";
import { getDefaultConfig } from "../../config/default-config-loader.js";
import { getRolePrompt } from "../../prompts/role-prompt.js";
import { getImportantRulesPrompt } from "../../prompts/important-rules-prompt.js";
import { getSenderIntentPrompt } from "../../prompts/sender-intent-prompt.js";
import { getTargetAudiencePrompt } from "../../prompts/target-audience-prompt.js";
import { getTaskPrompt } from "../../prompts/task-prompt.js";
import { getRewritePlanPrompt } from "../../prompts/rewrite-plan-prompt.js";
import { getTextQualityPrompt } from "../../prompts/quality-evaluation-prompt.js";
import { getWordListUsagePrompt } from "../../prompts/word-list-usage-prompt.js";
import { buildUniqueTaskKeysFromLabels } from "../tasks/task-catalog-service.js";
import { defaultAudienceLabel } from "../target-audiences/target-audience-catalog-service.js";
import {
  decryptSecretValue,
  maskSecretValue,
} from "../../utils/crypto/encryption.js";

export type PromptName =
  | "role"
  | "importantRules"
  | "senderIntent"
  | "targetAudience"
  | "task"
  | "rewritePlan"
  | "qualityEvaluation"
  | "wordListUsage";

export type ProviderName = ProviderId;

export interface GeminiProviderConfig extends LlmSettings {
  model: string;
  temperature: number;
  maxOutputTokens: number;
  useWebSearch: boolean;
  useThinking: boolean;
  updatedAt?: Date;
}

export interface PromptParams {
  targetAudience?: string;
  taskPromptMode?: "rewritePlanDraft" | "sourceAnalysis";
  taskKey?: string;
}

export interface PromptSummary {
  name: string;
  activeVersion: number;
  updatedAt: Date;
}

export interface PromptVersionSummary {
  version: number;
  updatedAt: Date;
  isActive: boolean;
}

export interface MaskedSecret {
  name: string;
  masked: string;
}

export interface GlobalConfig {
  provider: AIProvider;
  retryCount: number;
  rewritePlanTasks: RewritePlanTaskSettings;
  runtimeSettings: RuntimeSettings;
  updatedAt?: Date;
  updatedBy?: string | null;
}

export type RewritePlanTaskSettings = Record<string, boolean>;
export type RuntimeSettings = Record<string, unknown>;

const DEFAULT_CACHE_TTL_MS = 45000;
const GLOBAL_CONFIG_KEY = "global";
const TASK_HEADING = "UPPGIFT:";
const TARGET_AUDIENCE_HEADING = "MÅLGRUPP:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function getDefaultRewritePlanTasksFromConfig(): RewritePlanTaskSettings {
  const defaultConfig = getDefaultConfig();
  const sortedTasks = [...defaultConfig.settings.tasks].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
  const generatedTaskKeys = buildUniqueTaskKeysFromLabels(
    sortedTasks.map((task) => task.label),
    sortedTasks.map((task) => task.key),
  );

  const settings: RewritePlanTaskSettings = {};
  sortedTasks.forEach((task, index) => {
    const key = generatedTaskKeys[index];
    if (key) {
      settings[key] = task.rewritePlanEnabled;
    }
  });

  return settings;
}

function resolveRewritePlanTasks(value: unknown): RewritePlanTaskSettings {
  const result: RewritePlanTaskSettings = {};
  if (!isRecord(value)) {
    return result;
  }

  for (const [key, candidate] of Object.entries(value)) {
    if (typeof candidate === "boolean") {
      result[key] = candidate;
    }
  }

  return result;
}

function resolveRuntimeSettings(value: unknown): RuntimeSettings {
  const result: RuntimeSettings = {};
  if (!isRecord(value)) {
    return result;
  }

  for (const [key, candidate] of Object.entries(value)) {
    result[key] = candidate;
  }

  return result;
}

function withHeading(content: string, heading: string): string {
  const trimmedStart = content.trimStart();
  const headingWithNewline = `${heading}\n`;

  const body = trimmedStart.startsWith(headingWithNewline)
    ? trimmedStart.slice(headingWithNewline.length).trimStart()
    : trimmedStart === heading
      ? ""
      : content.trim();

  if (body.length === 0) {
    return heading;
  }

  return `${heading}\n${body}`;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class ConfigService {
  private revision = 0;
  private readonly cacheTtlMs: number;
  private promptCache: CacheEntry<Map<string, string>> | null = null;
  private providerCache = new Map<ProviderId, CacheEntry<GeminiProviderConfig>>();
  private secretsCache: CacheEntry<Map<string, string>> | null = null;
  private globalConfigCache: CacheEntry<GlobalConfig> | null = null;

  constructor(cacheTtlMs: number = DEFAULT_CACHE_TTL_MS) {
    this.cacheTtlMs = cacheTtlMs;
  }

  refresh(): void {
    // Reads started before a committed import must not repopulate the old cache.
    this.revision++;
    this.promptCache = null;
    this.providerCache.clear();
    this.secretsCache = null;
    this.globalConfigCache = null;
  }

  async getDefaultTargetAudienceLabel(): Promise<string> {
    return defaultAudienceLabel(await this.getRuntimeSettings());
  }

  private isCacheValid<T>(entry: CacheEntry<T> | null): entry is CacheEntry<T> {
    return Boolean(entry && entry.expiresAt > Date.now());
  }

  private async loadActivePrompts(): Promise<Map<string, string>> {
    if (this.isCacheValid(this.promptCache)) {
      return this.promptCache.value;
    }

    const prisma = getPrismaClient();
    const revision = this.revision;
    const activePrompts = await prisma.promptTemplate.findMany({
      where: { isActive: true },
    });

    const promptMap = new Map<string, string>();
    for (const prompt of activePrompts) {
      promptMap.set(prompt.name, prompt.content);
    }

    if (revision !== this.revision) return this.loadActivePrompts();
    this.promptCache = {
      value: promptMap,
      expiresAt: Date.now() + this.cacheTtlMs,
    };

    return promptMap;
  }

  async getPrompt(
    name: PromptName,
    params: PromptParams = {},
  ): Promise<string> {
    const overrides = await this.loadActivePrompts();

    switch (name) {
      case "role":
        return overrides.get("role") || getRolePrompt;
      case "importantRules":
        return overrides.get("importantRules") || getImportantRulesPrompt;
      case "senderIntent":
        return overrides.get("senderIntent") || getSenderIntentPrompt;
      case "targetAudience":
        const audience =
          params.targetAudience || await this.getDefaultTargetAudienceLabel();
        const audienceKey = `targetAudience:${audience}`;
        const prompt =
          overrides.get(audienceKey) ||
          overrides.get("targetAudience") ||
          getTargetAudiencePrompt(audience);
        return withHeading(prompt, TARGET_AUDIENCE_HEADING);
      case "task":
        if (params.taskPromptMode === "sourceAnalysis") {
          return "KÄLLANALYS (INTERN STYRNING)\nGranska hela denna del av originaltexten. Inventera sakuppgifter, huvudbudskap, konsekvenser, villkor, datum, namn, citat och logiska samband. Ta även med viktig information i slutet. Bevara exakta uppgifter och citat; lägg inte till något. Ingen gräns på antal punkter: täck hela delen. Ange vad som är viktigast för målgruppen och den valda uppgiften, utan att låsa en slutlig disposition. Returnera endast källanteckningar för en senare gemensam prioritering.";
        }
        if (params.taskPromptMode === "rewritePlanDraft") {
          const rewritePlan =
            overrides.get("rewritePlan") || getRewritePlanPrompt;
          return withHeading(rewritePlan, TASK_HEADING);
        }
        {
          const resolvedTaskKey =
            typeof params.taskKey === "string" &&
            params.taskKey.trim().length > 0
              ? params.taskKey.trim()
              : undefined;

          if (resolvedTaskKey) {
            const taskOverride = overrides.get(`task:${resolvedTaskKey}`);
            if (taskOverride) {
              return withHeading(taskOverride, TASK_HEADING);
            }
          }

          const genericOverride = overrides.get("task");
          if (genericOverride) {
            return withHeading(genericOverride, TASK_HEADING);
          }

          return withHeading(getTaskPrompt(resolvedTaskKey), TASK_HEADING);
        }
      case "rewritePlan":
        return overrides.get("rewritePlan") || getRewritePlanPrompt;
      case "qualityEvaluation":
        return overrides.get("qualityEvaluation") || getTextQualityPrompt;
      case "wordListUsage":
        return overrides.get("wordListUsage") || getWordListUsagePrompt;
      default:
        return "";
    }
  }

  async getAllPrompts(): Promise<Record<PromptName, string>> {
    const overrides = await this.loadActivePrompts();

    return {
      role: overrides.get("role") || getRolePrompt,
      importantRules:
        overrides.get("importantRules") || getImportantRulesPrompt,
      senderIntent: overrides.get("senderIntent") || getSenderIntentPrompt,
      targetAudience: await this.getPrompt("targetAudience"),
      task: withHeading(overrides.get("task") || getTaskPrompt(), TASK_HEADING),
      rewritePlan: overrides.get("rewritePlan") || getRewritePlanPrompt,
      qualityEvaluation:
        overrides.get("qualityEvaluation") || getTextQualityPrompt,
      wordListUsage: overrides.get("wordListUsage") || getWordListUsagePrompt,
    };
  }

  private normalizeProvider(provider: string | null | undefined): AIProvider {
    if (provider === "gemini-2.5-flash") return "gemini";
    if (
      provider &&
      Object.values(AI_PROVIDERS).includes(provider as AIProvider)
    ) {
      return provider as AIProvider;
    }

    const configuredProvider = getDefaultConfig().settings.global.provider;
    if (
      configuredProvider &&
      Object.values(AI_PROVIDERS).includes(configuredProvider as AIProvider)
    ) {
      return configuredProvider as AIProvider;
    }

    return AI_PROVIDERS.GEMINI_2_5_FLASH;
  }

  private async loadGlobalConfig(): Promise<GlobalConfig> {
    if (this.isCacheValid(this.globalConfigCache)) {
      return this.globalConfigCache.value;
    }

    const prisma = getPrismaClient();
    type StoredGlobalConfig = {
      provider: string;
      retryCount: number;
      rewritePlanTasks?: unknown;
      runtimeSettings?: unknown;
      updatedAt: Date;
      updatedBy: string | null;
    };

    const revision = this.revision;
    const storedConfig = (await prisma.globalConfig.findUnique({
      where: { configKey: GLOBAL_CONFIG_KEY },
    })) as StoredGlobalConfig | null;

    const defaultConfig = getDefaultConfig();
    const defaultProvider = this.normalizeProvider(
      defaultConfig.settings.global.provider,
    );
    const defaultRetryCount =
      Number.isInteger(defaultConfig.settings.global.retryCount) &&
      defaultConfig.settings.global.retryCount >= 1
        ? defaultConfig.settings.global.retryCount
        : 5;
    const defaultRewritePlanTasks = getDefaultRewritePlanTasksFromConfig();
    const defaultRuntimeSettings = resolveRuntimeSettings(
      defaultConfig.settings.global.runtimeSettings,
    );

    const config: GlobalConfig = storedConfig
      ? {
          provider: this.normalizeProvider(storedConfig.provider),
          retryCount:
            storedConfig.retryCount >= 1
              ? storedConfig.retryCount
              : defaultRetryCount,
          rewritePlanTasks: resolveRewritePlanTasks(
            storedConfig.rewritePlanTasks,
          ),
          runtimeSettings: resolveRuntimeSettings(storedConfig.runtimeSettings),
          updatedAt: storedConfig.updatedAt,
          updatedBy: storedConfig.updatedBy,
        }
      : {
          provider: defaultProvider,
          retryCount: defaultRetryCount,
          rewritePlanTasks: defaultRewritePlanTasks,
          runtimeSettings: defaultRuntimeSettings,
        };

    if (revision !== this.revision) return this.loadGlobalConfig();
    this.globalConfigCache = {
      value: config,
      expiresAt: Date.now() + this.cacheTtlMs,
    };

    return config;
  }

  async getGlobalConfig(): Promise<GlobalConfig> {
    return this.loadGlobalConfig();
  }

  async getRewritePlanTasks(): Promise<RewritePlanTaskSettings> {
    const globalConfig = await this.loadGlobalConfig();
    return globalConfig.rewritePlanTasks;
  }

  async getRuntimeSettings(): Promise<RuntimeSettings> {
    const globalConfig = await this.loadGlobalConfig();
    return globalConfig.runtimeSettings;
  }

  async getRewritePlanTaskSetting(taskKey: string): Promise<boolean> {
    const globalConfig = await this.loadGlobalConfig();
    return globalConfig.rewritePlanTasks[taskKey] ?? true;
  }

  async getActiveProvider(): Promise<AIProvider> {
    const globalConfig = await this.loadGlobalConfig();
    return globalConfig.provider;
  }

  async getRetryCount(): Promise<number> {
    const globalConfig = await this.loadGlobalConfig();
    return globalConfig.retryCount;
  }

  async getProviderConfig(
    provider: ProviderName = "gemini",
  ): Promise<GeminiProviderConfig> {
    const cached = this.providerCache.get(provider) ?? null;
    if (this.isCacheValid(cached)) {
      return cached.value;
    }

    const prisma = getPrismaClient();
    type StoredProviderConfig = {
      model: string;
      modelProfile?: string | null;
      temperature: number;
      maxOutputTokens: number;
      useWebSearch?: boolean;
      useThinking?: boolean;
      contextWindow?: number | null;
      taskModel?: string | null;
      backgroundModel?: string | null;
      updatedAt: Date;
    };
    const revision = this.revision;
    const storedConfig = (await prisma.providerConfig.findUnique({
      where: { provider },
    })) as StoredProviderConfig | null;

    const defaultGeminiConfig = getDefaultConfig().settings.providers[provider] ?? defaultProviderSettings(provider);
    const defaultUseWebSearch = Boolean(defaultGeminiConfig.useWebSearch);
    const defaultUseThinking = Boolean(defaultGeminiConfig.useThinking);

    const mergedConfig: GeminiProviderConfig = storedConfig
      ? {
          model: storedConfig.model,
          modelProfile: storedConfig.modelProfile ?? findModelDefinition(provider, storedConfig.model)?.id ?? null,
          temperature: storedConfig.temperature,
          maxOutputTokens: storedConfig.maxOutputTokens,
          useWebSearch: storedConfig.useWebSearch ?? defaultUseWebSearch,
          useThinking: storedConfig.useThinking ?? defaultUseThinking,
          contextWindow: storedConfig.contextWindow ?? modelCapabilities(provider, storedConfig.model, storedConfig.modelProfile).contextWindow,
          taskModel: storedConfig.taskModel,
          backgroundModel: storedConfig.backgroundModel,
          updatedAt: storedConfig.updatedAt,
        }
      : {
          model: defaultGeminiConfig.model,
          modelProfile: defaultGeminiConfig.modelProfile,
          temperature: defaultGeminiConfig.temperature,
          maxOutputTokens: defaultGeminiConfig.maxOutputTokens,
          useWebSearch: defaultUseWebSearch,
          useThinking: defaultUseThinking,
          contextWindow: defaultGeminiConfig.contextWindow ?? modelCapabilities(provider, defaultGeminiConfig.model).contextWindow,
          taskModel: defaultGeminiConfig.taskModel,
          backgroundModel: defaultGeminiConfig.backgroundModel,
        };

    if (revision !== this.revision) return this.getProviderConfig(provider);
    this.providerCache.set(provider, {
      value: mergedConfig,
      expiresAt: Date.now() + this.cacheTtlMs,
    });

    return mergedConfig;
  }

  private async loadSecrets(): Promise<Map<string, string>> {
    if (this.isCacheValid(this.secretsCache)) {
      return this.secretsCache.value;
    }

    const prisma = getPrismaClient();
    const secrets = await prisma.secret.findMany();
    const secretMap = new Map<string, string>();

    for (const secret of secrets) {
      secretMap.set(secret.name, secret.cipherText);
    }

    this.secretsCache = {
      value: secretMap,
      expiresAt: Date.now() + this.cacheTtlMs,
    };

    return secretMap;
  }

  async getSecret(name: string): Promise<string | null> {
    const secretMap = await this.loadSecrets();
    const cipherText = secretMap.get(name);
    if (!cipherText) {
      return null;
    }

    try {
      return decryptSecretValue(cipherText);
    } catch (error) {
      return null;
    }
  }

  async listMaskedSecrets(): Promise<MaskedSecret[]> {
    const secretMap = await this.loadSecrets();
    const masked: MaskedSecret[] = [];

    for (const [name, cipherText] of secretMap.entries()) {
      let value: string | null = null;
      try {
        value = decryptSecretValue(cipherText);
      } catch (error) {
        value = null;
      }

      masked.push({
        name,
        masked: value ? maskSecretValue(value) : "****",
      });
    }

    return masked;
  }
}

const configService = new ConfigService();

export default configService;
