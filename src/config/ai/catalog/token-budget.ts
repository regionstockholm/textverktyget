import type { ModelCapabilities } from "./types.js";

type TokenLimits = Pick<ModelCapabilities, "contextWindow" | "maxInputTokens" | "maxOutputTokens">;

export function inputTokenBudget(limits: TokenLimits, output: number, context = limits.contextWindow): number {
  const window = Math.min(context, limits.contextWindow);
  return Math.max(0, Math.min(window - Math.min(output, limits.maxOutputTokens), limits.maxInputTokens ?? window));
}
