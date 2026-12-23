import type { AIProvider } from "../../config/ai/ai-config.js";
import {
  assertProviderConfigured, defaultProviderSettings, normalizeProviderId, validateLlmSettings,
  type LlmSettings, type ProviderId,
} from "../../config/ai/provider-registry.js";
import { TASK_WEB_SEARCH_MODES, type TaskWebSearchMode } from "../../config/tasks/task-contract.js";
import { validateTaskKey } from "../tasks/task-catalog-service.js";

export const BACKUP_SCHEMA_VERSION = 7 as const;
export const BACKUP_APP_ID = "textverktyg" as const;

export type BackupSystemPrompt = {
  name: string;
  content: string;
};

export type BackupTargetAudienceCategory = {
  name: string;
  sortOrder: number;
};

export type BackupTargetAudience = {
  label: string;
  category: string;
  sortOrder: number;
  prompt: {
    content: string;
  };
};

export type BackupTaskDefinition = {
  key?: string;
  label: string;
  description?: string | null;
  enabled: boolean;
  sortOrder: number;
  targetAudienceEnabled: boolean;
  rewritePlanEnabled: boolean;
  reasoningEnabled: boolean;
  webSearchMode: TaskWebSearchMode;
  prompt: {
    content: string;
  };
};

export type BackupOrdlistaEntry = {
  fromWord: string;
  toWord: string;
};

export type BackupPayload = {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  app: typeof BACKUP_APP_ID;
  exportedAt: string;
  settings: {
    global: {
      provider: AIProvider;
      retryCount: number;
      runtimeSettings?: Record<string, unknown>;
    };
    providers: Record<string, LlmSettings> & { gemini: LlmSettings };
    systemPrompts: BackupSystemPrompt[];
    targetAudienceCategories: BackupTargetAudienceCategory[];
    targetAudiences: BackupTargetAudience[];
    tasks: BackupTaskDefinition[];
    ordlista: BackupOrdlistaEntry[];
  };
};

export type BackupValidationResult =
  | { ok: true; payload: BackupPayload; upgradedFrom?: 4 | 5 | 6 }
  | { ok: false; errors: string[] };

const REQUIRED_SYSTEM_PROMPTS = new Set<string>([
  "role",
  "importantRules",
  "senderIntent",
  "rewritePlan",
  "qualityEvaluation",
  "wordListUsage",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/** Upgrade a current-version legacy backup without mutating the uploaded JSON. */
export function upgradeLegacyBackup(value: unknown): unknown {
  if (!isRecord(value) || ![4, 5, 6].includes(value.schemaVersion as number) || !isRecord(value.settings)) {
    return value;
  }
  const tasks = value.settings.tasks;
  return {
    ...value,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    settings: {
      ...value.settings,
      global: isRecord(value.settings.global) ? { ...value.settings.global, provider: value.settings.global.provider === "gemini-2.5-flash" ? "gemini" : value.settings.global.provider } : value.settings.global,
      tasks: Array.isArray(tasks)
        ? tasks.map((task) => isRecord(task) ? {
          ...task,
          reasoningEnabled: value.schemaVersion === 4 && task.reasoningEnabled === undefined
            ? true
            : task.reasoningEnabled,
          webSearchMode: task.webSearchMode === undefined ? "inherit" : task.webSearchMode,
        } : task)
        : tasks,
    },
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isValidDateString(value: unknown): boolean {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validateSystemPrompts(value: unknown, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push("settings.systemPrompts must be an array.");
    return;
  }

  const seen = new Set<string>();
  const presentRequired = new Set<string>();
  value.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`settings.systemPrompts[${index}] must be an object.`);
      return;
    }
    if (!isNonEmptyString(entry.name)) {
      errors.push(`settings.systemPrompts[${index}].name must be a string.`);
      return;
    }
    if (!isNonEmptyString(entry.content)) {
      errors.push(`settings.systemPrompts[${index}].content must be a string.`);
    }
    if (entry.name !== entry.name.trim() || /^(task|targetAudience):/.test(entry.name) || entry.name === "task") {
      errors.push(`settings.systemPrompts[${index}].name is invalid or reserved.`);
    }
    if (seen.has(entry.name)) {
      errors.push(`settings.systemPrompts[${index}].name is duplicated.`);
    }
    seen.add(entry.name);
    if (REQUIRED_SYSTEM_PROMPTS.has(entry.name)) {
      presentRequired.add(entry.name);
    }
  });

  for (const requiredName of REQUIRED_SYSTEM_PROMPTS) {
    if (!presentRequired.has(requiredName)) {
      errors.push(`settings.systemPrompts must include '${requiredName}'.`);
    }
  }
}

function validateTargetAudienceCategories(value: unknown, errors: string[]): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(value) || !value.length) {
    errors.push("settings.targetAudienceCategories must include at least one category.");
    return names;
  }

  const sortOrders = new Set<number>();
  value.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`settings.targetAudienceCategories[${index}] must be an object.`);
      return;
    }
    if (!isNonEmptyString(entry.name) || entry.name !== entry.name.trim()) {
      errors.push(`settings.targetAudienceCategories[${index}].name must be a string.`);
      return;
    }
    if (!isPositiveInteger(entry.sortOrder)) {
      errors.push(
        `settings.targetAudienceCategories[${index}].sortOrder must be a positive integer.`,
      );
      return;
    }
    if (names.has(entry.name)) {
      errors.push(`settings.targetAudienceCategories[${index}].name is duplicated.`);
    }
    if (sortOrders.has(entry.sortOrder)) {
      errors.push(
        `settings.targetAudienceCategories[${index}].sortOrder is duplicated.`,
      );
    }
    names.add(entry.name);
    sortOrders.add(entry.sortOrder);
  });

  return names;
}

function validateTargetAudiences(
  value: unknown,
  categoryNames: Set<string>,
  errors: string[],
): void {
  if (!Array.isArray(value) || !value.length) {
    errors.push("settings.targetAudiences must include at least one audience.");
    return;
  }

  const labels = new Set<string>();
  const categorySortOrders = new Map<string, Set<number>>();

  value.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`settings.targetAudiences[${index}] must be an object.`);
      return;
    }

    if (!isNonEmptyString(entry.label) || entry.label !== entry.label.trim()) {
      errors.push(`settings.targetAudiences[${index}].label must be a string.`);
      return;
    }
    if (labels.has(entry.label)) {
      errors.push(`settings.targetAudiences[${index}].label is duplicated.`);
    }
    labels.add(entry.label);

    if (!isNonEmptyString(entry.category)) {
      errors.push(`settings.targetAudiences[${index}].category must be a string.`);
      return;
    }
    if (!categoryNames.has(entry.category)) {
      errors.push(
        `settings.targetAudiences[${index}].category references unknown category '${entry.category}'.`,
      );
    }

    if (!isPositiveInteger(entry.sortOrder)) {
      errors.push(
        `settings.targetAudiences[${index}].sortOrder must be a positive integer.`,
      );
    } else {
      const perCategory = categorySortOrders.get(entry.category) || new Set<number>();
      if (perCategory.has(entry.sortOrder)) {
        errors.push(
          `settings.targetAudiences[${index}].sortOrder is duplicated in category '${entry.category}'.`,
        );
      }
      perCategory.add(entry.sortOrder);
      categorySortOrders.set(entry.category, perCategory);
    }

    if (!isRecord(entry.prompt)) {
      errors.push(`settings.targetAudiences[${index}].prompt must be an object.`);
      return;
    }
    if (!isNonEmptyString(entry.prompt.content)) {
      errors.push(`settings.targetAudiences[${index}].prompt.content must be a string.`);
    }
  });
}

function validateTasks(value: unknown, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push("settings.tasks must be an array.");
    return;
  }
  if (value.length === 0) {
    errors.push("settings.tasks must include at least one task.");
    return;
  }

  const labels = new Set<string>();
  const keys = new Set<string>();
  const sortOrders = new Set<number>();
  value.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`settings.tasks[${index}] must be an object.`);
      return;
    }

    if (entry.key !== undefined) {
      const { valid, key } = validateTaskKey(entry.key);
      if (!valid || key !== entry.key || keys.has(key)) {
        errors.push(`settings.tasks[${index}].key is invalid or duplicated.`);
      }
      keys.add(key);
    }
    if (!isNonEmptyString(entry.label) || entry.label !== entry.label.trim() || entry.label.length > 120) {
      errors.push(`settings.tasks[${index}].label must be 1-120 characters without surrounding spaces.`);
      return;
    }
    if (labels.has(entry.label)) {
      errors.push(`settings.tasks[${index}].label is duplicated.`);
    }
    labels.add(entry.label);

    if (entry.description != null && (typeof entry.description !== "string" || entry.description.length > 500)) {
      errors.push(`settings.tasks[${index}].description must be a string of at most 500 characters or null.`);
    }
    if (typeof entry.enabled !== "boolean") {
      errors.push(`settings.tasks[${index}].enabled must be boolean.`);
    }
    if (!isPositiveInteger(entry.sortOrder)) {
      errors.push(`settings.tasks[${index}].sortOrder must be a positive integer.`);
    } else if (sortOrders.has(entry.sortOrder)) {
      errors.push(`settings.tasks[${index}].sortOrder is duplicated.`);
    } else {
      sortOrders.add(entry.sortOrder);
    }
    if (typeof entry.targetAudienceEnabled !== "boolean") {
      errors.push(`settings.tasks[${index}].targetAudienceEnabled must be boolean.`);
    }
    if (typeof entry.rewritePlanEnabled !== "boolean") {
      errors.push(`settings.tasks[${index}].rewritePlanEnabled must be boolean.`);
    }
    if (typeof entry.reasoningEnabled !== "boolean") {
      errors.push(`settings.tasks[${index}].reasoningEnabled must be boolean.`);
    }
    if (!TASK_WEB_SEARCH_MODES.includes(entry.webSearchMode as TaskWebSearchMode)) {
      errors.push(`settings.tasks[${index}].webSearchMode must be inherit, off or on.`);
    }

    if (!isRecord(entry.prompt)) {
      errors.push(`settings.tasks[${index}].prompt must be an object.`);
      return;
    }
    if (!isNonEmptyString(entry.prompt.content)) {
      errors.push(`settings.tasks[${index}].prompt.content must be a string.`);
    }
  });
}

function validateOrdlista(value: unknown, errors: string[]): void {
  if (!Array.isArray(value)) {
    errors.push("settings.ordlista must be an array.");
    return;
  }

  const seenFromWord = new Set<string>();
  value.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`settings.ordlista[${index}] must be an object.`);
      return;
    }
    if (!isNonEmptyString(entry.fromWord)) {
      errors.push(`settings.ordlista[${index}].fromWord must be a string.`);
      return;
    }
    if (!isNonEmptyString(entry.toWord)) {
      errors.push(`settings.ordlista[${index}].toWord must be a string.`);
      return;
    }
    if (seenFromWord.has(entry.fromWord)) {
      errors.push(`settings.ordlista[${index}].fromWord is duplicated.`);
    }
    seenFromWord.add(entry.fromWord);
  });
}

function validateRuntimeSettings(runtime: Record<string, unknown>, errors: string[]): void {
  const ranges: Record<string, Record<string, [number, number]>> = {
    retry: { providerMaxRetries: [0, 20], qualityMaxAttempts: [1, 10] },
    repair: { budget: [1, 10], minSubscore: [1, 10] },
    globalRateLimit: { windowMs: [1000, 3600000], max: [1, 1000] },
    apiRateLimit: { windowMs: [1000, 3600000], standard: [1, 10000], quality: [1, 10000], summarize: [1, 10000], fileUpload: [1, 10000] },
    summarizeQueue: { maxConcurrentJobs: [1, 200], maxQueueSize: [1, 5000], maxWaitMs: [1000, 300000], retryAfterSeconds: [1, 300] },
    stageConcurrency: { analysis: [1, 200], rewrite: [1, 200], critic: [1, 200] },
    upload: { maxFileSizeMB: [1, 100] },
    autoProfile: { evaluateEverySeconds: [5, 300], windowSeconds: [10, 900], minDwellSeconds: [0, 3600], cooldownSeconds: [0, 3600] },
  };
  for (const [section, fields] of Object.entries(ranges)) {
    const values = runtime[section];
    if (values === undefined) continue;
    if (!isRecord(values)) {
      errors.push(`runtimeSettings.${section} must be an object.`);
      continue;
    }
    for (const [name, [min, max]] of Object.entries(fields)) {
      const n = values[name];
      if (n !== undefined && (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max)) {
        errors.push(`runtimeSettings.${section}.${name} must be an integer between ${min} and ${max}.`);
      }
    }
  }
  const quality = runtime.quality;
  if (quality !== undefined && (!isRecord(quality) || (quality.temperature !== undefined &&
    (typeof quality.temperature !== "number" || quality.temperature < 0 || quality.temperature > 1)))) {
    errors.push("Invalid runtime quality settings or temperature.");
  }
  if (runtime.providerRpm !== undefined && (!isRecord(runtime.providerRpm) ||
    Object.values(runtime.providerRpm).some(rpm => !isPositiveInteger(rpm) || rpm > 10000))) {
    errors.push("Provider RPM must be between 1 and 10000.");
  }
}

export function validateBackupPayload(value: unknown, options: { requireConfiguredProviders?: boolean } = {}): BackupValidationResult {
  const errors: string[] = [];
  const upgradedFrom = isRecord(value) && (value.schemaVersion === 4 || value.schemaVersion === 5 || value.schemaVersion === 6) ? value.schemaVersion : undefined;
  value = upgradeLegacyBackup(value);

  if (!isRecord(value)) {
    return { ok: false, errors: ["Payload must be an object."] };
  }

  if (value.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be 4, 5, 6 or ${BACKUP_SCHEMA_VERSION}.`);
  }
  if (value.app !== BACKUP_APP_ID) {
    errors.push("app must be textverktyg.");
  }
  if (!isValidDateString(value.exportedAt)) {
    errors.push("exportedAt must be an ISO date string.");
  }

  const settings = value.settings;
  if (!isRecord(settings)) {
    errors.push("settings must be an object.");
    return { ok: false, errors };
  }

  const global = settings.global;
  if (!isRecord(global) || !isNonEmptyString(global.provider)) {
    return { ok: false, errors: [...errors, "settings.global.provider must be a string."] };
  }
  let active: ProviderId;
  try {
    active = normalizeProviderId(global.provider);
  } catch {
    return { ok: false, errors: [...errors, "settings.global.provider must be a supported provider."] };
  }
  if (!isPositiveInteger(global.retryCount) || global.retryCount > 10) {
    errors.push("settings.global.retryCount must be between 1 and 10.");
  }
  if (global.runtimeSettings !== undefined && !isRecord(global.runtimeSettings)) {
    errors.push("settings.global.runtimeSettings must be an object.");
  }
  const runtime = isRecord(global.runtimeSettings) ? global.runtimeSettings : {};
  validateRuntimeSettings(runtime, errors);
  const fallback = runtime.aiFallback;
  const enabled = new Set<string>([active]);
  if (fallback !== undefined) {
    if (!isRecord(fallback) || typeof fallback.enabled !== "boolean") {
      errors.push("settings.global.runtimeSettings.aiFallback must have a boolean enabled flag.");
    } else if (fallback.enabled) {
      if (!isNonEmptyString(fallback.provider) || fallback.provider === active) {
        errors.push("Fallback provider must be set and differ from the active provider.");
      } else {
        enabled.add(fallback.provider);
      }
    }
  }

  const providers = settings.providers;
  const normalized: Record<string, LlmSettings> = {};
  if (!isRecord(providers)) {
    errors.push("settings.providers must be an object.");
  } else {
    if (!isRecord(providers.gemini)) {
      errors.push("settings.providers.gemini must be an object.");
    }
    // Older exports may reference a catalog default without a saved provider row.
    for (const provider of new Set([...Object.keys(providers), ...enabled])) {
      try {
        const id = normalizeProviderId(provider);
        if (id !== provider) throw new Error("Use the canonical provider ID.");
        if (options.requireConfiguredProviders && enabled.has(id)) assertProviderConfigured(id);
        const input = Object.hasOwn(providers, id) ? providers[id] : defaultProviderSettings(id);
        normalized[id] = validateLlmSettings(id, input, { allowInactive: !enabled.has(id) });
      } catch (error) { errors.push(`settings.providers.${provider}: ${error instanceof Error ? error.message : "Invalid settings"}`); }
    }
  }

  validateSystemPrompts(settings.systemPrompts, errors);
  const categoryNames = validateTargetAudienceCategories(
    settings.targetAudienceCategories,
    errors,
  );
  validateTargetAudiences(settings.targetAudiences, categoryNames, errors);
  validateTasks(settings.tasks, errors);
  validateOrdlista(settings.ordlista, errors);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const payload = value as BackupPayload;
  return {
    ok: true,
    payload: {
      ...payload,
      settings: {
        ...payload.settings,
        global: { ...payload.settings.global, provider: active },
        providers: normalized as BackupPayload["settings"]["providers"],
        tasks: [...payload.settings.tasks].sort((a, b) => a.sortOrder - b.sortOrder),
      },
    },
    upgradedFrom,
  };
}
