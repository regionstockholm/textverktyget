// Research snapshot; no runtime fetch. Edit a custom profile to override installation limits.
import { defineModel } from "../../../validation.js";
import type { GeminiModelInput } from "../types.js";
export default defineModel({
  "provider": "gemini",
  "id": "gemini-3.5-flash",
  "displayName": "Gemini 3.5 Flash",
  "limits": {
    "contextWindow": 1048576,
    "maxOutputTokens": 65536,
    "verification": "verified"
  },
  "reasoning": {
    "mode": "gemini-level",
    "enabledLevel": "low",
    "disabledLevel": "low",
    "canDisable": false
  },
  "temperature": "unsupported",
  "structuredOutput": "json-schema",
  "status": "deprecated",
  "metadata": {
    "reviewedAt": "2026-12-02",
    "revision": 3,
    "replacementModelId": "gemini-3.6-flash",
    "sources": [
      "https://github.com/google-gemini/cookbook/blob/main/quickstarts/Grounding.ipynb",
      "https://github.com/google-gemini/cookbook/blob/archive/generate-content-api/quickstarts/Grounding.ipynb",
      "https://ai.google.dev/gemini-api/docs/deprecations"
    ],
    "notes": "Google dirigerar om anrop till ersättaren.",
    "generatedBy": "catalog-maintenance",
    "sourceHash": "add7e228ebaac2430f1d53c206623bd8b341e21b8b721b32eccf427ee4a8d9b5"
  },
  "apiStyle": "chat",
  "readiness": {
    "adapter": "supported",
    "live": "untested",
    "specifications": "verified"
  },
  "apiModelId": "gemini-3.5-flash",
  "aliases": [],
  "webSearch": true,
  "outputTokenParameter": "max_tokens",
  "deploymentRequired": false,
  "defaults": {
    "temperature": 0.7,
    "outputFraction": 0.95
  }
} satisfies GeminiModelInput);
