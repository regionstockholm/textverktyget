import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function requireTestDatabase(env) {
  const target = env.TEST_DATABASE_URL;
  if (!target) throw new Error("Run the Docker test stack with a separate disposable TEST_DATABASE_URL database.");
  const identity = value => {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname === "/" || !url.pathname) throw new Error("Invalid PostgreSQL test database URL");
    const host = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ? "loopback" : url.hostname;
    // shortcut: DNS aliases cannot prove database isolation; operators must use a disposable database.
    return `${host}:${url.port || "5432"}${decodeURIComponent(url.pathname)}`;
  };
  const testDatabase = identity(target);
  if (env.DATABASE_URL && testDatabase === identity(env.DATABASE_URL)) throw new Error("TEST_DATABASE_URL must not point to the normal DATABASE_URL database.");
  return target;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.env.DATABASE_URL = requireTestDatabase(process.env);
    process.env.RUN_USER_BACKUP_INTEGRATION_TESTS = "true";
    process.env.RUN_SUBMISSION_LOG_INTEGRATION_TESTS = "true";
    process.env.RUN_CONFIG_IMPORT_TESTS = "true";
    for (const [command, ...args] of [
      ["node_modules/.bin/prisma", "migrate", "deploy"],
      ["node", "--test", "--test-concurrency=1", "dist/tests/**/*.test.js"],
    ]) {
      const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
      if (result.error) throw result.error;
      if (result.status !== 0) process.exit(result.status ?? 1);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
