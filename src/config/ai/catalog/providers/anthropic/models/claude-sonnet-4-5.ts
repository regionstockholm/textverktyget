import { defineModel } from "../../../validation.js";
import type { AnthropicModelInput } from "../types.js";
export default defineModel({ provider: "anthropic", id: "claude-sonnet-4-5", displayName: "Claude Sonnet 4.5", aliases: ["claude-sonnet-4-5-20250929"],
  limits: { contextWindow: 200000, maxOutputTokens: 64000, verification: "verified" }, reasoning: { mode: "anthropic-budget", minimumBudget: 1024, defaultBudget: 8192, canDisable: true },
  temperature: "without-reasoning", structuredOutput: "prompt", nativeCapabilities: { structuredOutput: true, webSearch: true }, status: "retired",
  metadata: { reviewedAt: "2026-12-02", revision: 2, sources: ["https://platform.claude.com/docs/en/about-claude/model-deprecations"], retirementDate: "2026-11-30", replacementModelId: "claude-sonnet-5-5", notes: "" } } satisfies AnthropicModelInput);
