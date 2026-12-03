import { defineModel } from "../../../validation.js";
import type { AnthropicModelInput } from "../types.js";

export default defineModel({
  provider: "anthropic", id: "claude-haiku-5-5", displayName: "Claude Haiku 5.5",
  limits: { contextWindow: 1000000, maxOutputTokens: 128000, verification: "verified" },
  reasoning: { mode: "anthropic-adaptive", enabledEffort: "medium", canDisable: true },
  temperature: "unsupported", structuredOutput: "json-schema", status: "active",
  metadata: { reviewedAt: "2026-12-02", revision: 1, sources: ["https://platform.claude.com/docs/en/models/haiku-5-5/overview"], notes: "" },
} satisfies AnthropicModelInput);
