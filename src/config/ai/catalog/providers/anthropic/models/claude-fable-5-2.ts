import { defineModel } from "../../../validation.js";
import type { AnthropicModelInput } from "../types.js";

export default defineModel({
  provider: "anthropic", id: "claude-fable-5-2", displayName: "Claude Fable 5.2",
  limits: { contextWindow: 1000000, maxOutputTokens: 128000, verification: "verified" },
  reasoning: { mode: "anthropic-adaptive", enabledEffort: "medium", canDisable: false },
  temperature: "unsupported", structuredOutput: "json-schema", status: "active",
  metadata: { reviewedAt: "2026-12-02", revision: 1, sources: ["https://platform.claude.com/docs/en/models/fable-5-2/overview"], notes: "Anthropic kräver 30 dagars datalagring om inget undantag har beviljats." },
} satisfies AnthropicModelInput);
