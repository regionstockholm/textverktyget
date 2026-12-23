import { getPrismaClient } from "../../config/database/prisma-client.js";
import { getDefaultConfig } from "../../config/default-config-loader.js";
import { writeConfiguration } from "./config-import-service.js";

export async function applyDefaultConfigIfDatabaseEmpty(actor = "startup") {
  return getPrismaClient().$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE prompt_templates IN SHARE ROW EXCLUSIVE MODE`;
    const [prompts, globals, providers, tasks, words] = await Promise.all([
      tx.promptTemplate.count(), tx.globalConfig.count(), tx.providerConfig.count(),
      tx.taskDefinition.count(), tx.ordlistaEntry.count(),
    ]);
    if (prompts + globals + providers + tasks + words > 0) {
      if (!globals || !providers) {
        throw new Error("Configuration is incomplete. Restore the missing settings from backup; existing data was not changed.");
      }
      return { applied: false, reason: "already-initialized", promptsCreated: 0, tasksCreated: 0, ordlistaCreated: 0 };
    }

    const created = await writeConfiguration(tx, getDefaultConfig(), actor);
    return {
      applied: true, reason: "applied", promptsCreated: created.prompts,
      tasksCreated: created.tasks, ordlistaCreated: created.ordlista,
    };
  });
}
