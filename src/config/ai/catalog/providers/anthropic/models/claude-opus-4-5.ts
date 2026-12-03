import { defineModel } from "../../../validation.js";
import type { AnthropicModelInput } from "../types.js";
export default defineModel({ provider: "anthropic", id: "claude-opus-4-5", displayName: "Claude Opus 4.5", aliases: ["claude-opus-4-5-20251101"],
  limits: { contextWindow: 200000, maxOutputTokens: 64000, verification: "verified" }, reasoning: { mode: "anthropic-budget", minimumBudget: 1024, defaultBudget: 8192, canDisable: true },
  temperature: "without-reasoning", structuredOutput: "prompt", nativeCapabilities: { structuredOutput: true }, status: "deprecated",
  metadata: { reviewedAt: "2026-12-02", revision: 2, sources: ["https://platform.claude.com/docs/en/models/opus-4-5/overview", "https://platform.claude.com/docs/en/about-claude/model-deprecations"], retirementDate: "2027-01-22", replacementModelId: "claude-opus-5-5", notes: "" } } satisfies AnthropicModelInput);
