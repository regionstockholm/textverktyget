import { defineModel } from "../../../validation.js";
import type { GeminiModelInput } from "../types.js";

export default defineModel({
  provider: "gemini", id: "gemini-4-neon", displayName: "Gemini 4 Neon", aliases: ["models/gemini-4-neon"],
  limits: { contextWindow: 1048576, maxOutputTokens: 65536, verification: "verified" },
  reasoning: { mode: "gemini-level", enabledLevel: "medium", disabledLevel: "low", canDisable: false },
  temperature: "unsupported", structuredOutput: "json-schema", webSearch: true, status: "active",
  readiness: { adapter: "supported", specifications: "verified", live: "passed" },
  metadata: { reviewedAt: "2026-12-02", revision: 1, sources: ["https://ai.google.dev/gemini-api/docs/models/gemini-4-neon"], notes: "Kräver betald åtkomst." },
} satisfies GeminiModelInput);
