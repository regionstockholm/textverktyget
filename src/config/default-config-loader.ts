import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateBackupPayload, type BackupPayload } from "../services/config/backup-schema.js";

let cached: { path: string; config: BackupPayload } | undefined;

function defaultConfigPath(): string {
  return resolve(process.env.DEFAULT_CONFIG_JSON_PATH?.trim() || "config/default-config.json");
}

export function readDefaultConfig(): unknown {
  return JSON.parse(readFileSync(defaultConfigPath(), "utf8"));
}

// Publish a reload only after the database transaction has committed.
export function cacheDefaultConfig(config: BackupPayload): void {
  cached = { path: defaultConfigPath(), config };
}

export function getDefaultConfig(): BackupPayload {
  if (cached?.path === defaultConfigPath()) return cached.config;
  const result = validateBackupPayload(readDefaultConfig());
  if (!result.ok) throw new Error(`Invalid default configuration: ${result.errors.join("; ")}`);
  cacheDefaultConfig(result.payload);
  return result.payload;
}

export function clearDefaultConfigCache(): void {
  cached = undefined;
}
