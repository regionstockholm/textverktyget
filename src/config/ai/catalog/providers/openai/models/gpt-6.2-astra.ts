import { defineModel } from "../../../validation.js";
import type { OpenaiModelInput } from "../types.js";

export default defineModel({
  provider: "openai", id: "gpt-6.2-astra", displayName: "GPT-6.2 Astra", apiStyle: "responses",
  limits: { contextWindow: 1050000, maxInputTokens: 922000, maxOutputTokens: 128000, verification: "verified" },
  reasoning: { mode: "effort", enabledEffort: "low", disabledEffort: "low", canDisable: false },
  temperature: "unsupported", structuredOutput: "json-schema", status: "active",
  metadata: { reviewedAt: "2026-12-02", revision: 1, sources: ["https://developers.openai.com/api/docs/models/gpt-6.2-astra"], notes: "" },
} satisfies OpenaiModelInput);
