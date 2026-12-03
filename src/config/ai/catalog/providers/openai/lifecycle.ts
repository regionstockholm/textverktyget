import type { ModelDefinition } from "../../types.js";

const groups = [
  { status: "retired", retirementDate: "2025-07-14", models: ["gpt-4.5-preview"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2025-07-28", models: ["o1-preview"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2025-10-27", models: ["o1-mini"], replacementModelId: "gpt-6-luna" },
  { status: "retired", retirementDate: "2026-02-12", models: ["codex-mini-latest"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2026-02-17", models: ["chatgpt-4o-latest"], replacementModelId: "gpt-6-luna" },
  { status: "retired", retirementDate: "2026-03-26", models: ["gpt-4-turbo-preview"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2026-07-23", models: [
    "computer-use-preview", "gpt-4o-mini-search-preview", "gpt-4o-search-preview", "gpt-5-chat-latest",
    "gpt-5-codex", "gpt-5.1-chat-latest", "gpt-5.1-codex", "gpt-5.1-codex-max",
    "gpt-5.1-codex-mini", "gpt-5.2-codex", "o3-deep-research", "o4-mini-deep-research",
  ], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2026-08-10", models: ["gpt-5.2-chat-latest", "gpt-5.3-chat-latest"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2026-10-23", models: ["gpt-4", "gpt-4-turbo", "o1-pro", "o3-mini"], replacementModelId: "gpt-6.2-sol" },
  { status: "retired", retirementDate: "2026-10-23", models: ["gpt-3.5-turbo", "o4-mini"], replacementModelId: "gpt-6.1-terra" },
  { status: "retired", retirementDate: "2026-10-23", models: ["gpt-4.1-nano"], replacementModelId: "gpt-6-luna" },
  { status: "deprecated", retirementDate: "2026-12-11", models: ["gpt-5", "gpt-5-pro", "o3-pro"], replacementModelId: "gpt-6.2-sol" },
  { status: "deprecated", retirementDate: "2026-12-11", models: ["gpt-5-mini"], replacementModelId: "gpt-6.1-terra" },
  { status: "deprecated", retirementDate: "2026-12-11", models: ["gpt-5-nano"], replacementModelId: "gpt-6-luna" },
  { status: "deprecated", retirementDate: "2027-01-14", models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini"], replacementModelId: "gpt-6-luna" },
  { status: "deprecated", retirementDate: "2027-04-01", models: ["gpt-5.1", "gpt-5.3-codex"], replacementModelId: "gpt-6.2-sol" },
  { status: "deprecated", retirementDate: "2027-04-01", models: ["gpt-5.4-nano"], replacementModelId: "gpt-6-luna" },
] satisfies { status: "retired" | "deprecated"; retirementDate: string; replacementModelId: string; models: string[] }[];

export function withOpenaiLifecycle(model: ModelDefinition<"openai">): ModelDefinition<"openai"> {
  const lifecycle = groups.find(group => group.models.includes(model.id));
  if (!lifecycle) return model;
  return {
    ...model, status: lifecycle.status,
    metadata: {
      ...model.metadata, reviewedAt: "2026-12-02", revision: model.metadata.revision + 1,
      retirementDate: lifecycle.retirementDate, replacementModelId: lifecycle.replacementModelId,
      sources: [...model.metadata.sources, "https://developers.openai.com/api/docs/deprecations"],
    },
  };
}
