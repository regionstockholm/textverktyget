import { defineModel } from "../../../validation.js";
import type { GeminiModelInput } from "../types.js";

export default defineModel({
  provider: "gemini", id: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", aliases: ["models/gemini-4-hydrogen"],
  limits: { contextWindow: 1048576, maxOutputTokens: 65536, verification: "verified" },
  reasoning: { mode: "gemini-level", enabledLevel: "low", disabledLevel: "low", canDisable: false },
  temperature: "unsupported", structuredOutput: "json-schema", webSearch: true, status: "active",
  readiness: { adapter: "supported", specifications: "verified", live: "passed" },
  metadata: { reviewedAt: "2026-12-02", revision: 1, sources: ["https://ai.google.dev/gemini-api/docs/models/gemini-4-hydrogen"], notes: "" },
} satisfies GeminiModelInput);
