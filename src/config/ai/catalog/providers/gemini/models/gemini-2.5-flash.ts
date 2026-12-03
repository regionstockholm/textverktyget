import { defineModel } from "../../../validation.js";
import type { GeminiModelInput } from "../types.js";
export default defineModel({
  provider: "gemini", id: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash",
  aliases: ["models/gemini-2.5-flash"],
  limits: { contextWindow: 1048576, maxInputTokens: 1048576, maxOutputTokens: 65536, verification: "verified" },
  reasoning: { mode: "gemini-level", enabledLevel: "minimal", disabledLevel: "minimal", canDisable: false },
  temperature: "unsupported", structuredOutput: "json-schema", webSearch: true,
  status: "deprecated",
  metadata: { reviewedAt: "2026-12-02", revision: 2, replacementModelId: "gemini-3.5-flash-lite",
    sources: ["https://ai.google.dev/gemini-api/docs/deprecations", "https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite"],
    notes: "Google dirigerar om anrop till ersättaren sedan 2026-12-01." },
} satisfies GeminiModelInput);
