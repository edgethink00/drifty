import type { CliSetupChoice } from "../onboarding/cliChoice";

/**
 * Models a subscription CLI classifies with, lightest first. Classification runs
 * in the background on the person's own plan, so the menu keeps to light models
 * that spend little of its usage limit. Chat already passes these full ids to
 * each CLI (Claude Code --model, Codex -m).
 */
export const CLI_CLASSIFICATION_MODELS: Readonly<Record<CliSetupChoice, readonly string[]>> = {
  claude_cli: ["claude-haiku-5-5", "claude-sonnet-5-6"],
  codex_cli: ["gpt-6-luna", "gpt-6.2-sol"],
};

/** Models earlier versions offered, mapped to the current model of the same line. */
const FORMER_CLI_CLASSIFICATION_MODELS: Readonly<Record<string, string>> = {
  "claude-sonnet-5-5": "claude-sonnet-5-6",
  "gpt-6.1-sol": "gpt-6.2-sol",
};

/**
 * The model of the same line to run when the installed CLI is too old for
 * `model`: codex-cli before 0.166 refuses GPT-6.2 Sol but runs GPT-6.1 Sol
 * (measured 2027-01-01).
 */
export function olderCliClassificationModel(model: string): string | undefined {
  return Object.entries(FORMER_CLI_CLASSIFICATION_MODELS).find(([, current]) => current === model)?.[0];
}

export function isCliClassificationModel(choice: CliSetupChoice, model: unknown): model is string {
  return typeof model === "string" && CLI_CLASSIFICATION_MODELS[choice].includes(model);
}

/**
 * The model a subscription CLI runs. The provider keeps one model whichever way
 * it connects; one the CLI cannot run falls back to the lightest CLI model
 * without changing the saved choice.
 */
export function cliClassificationModel(
  choice: CliSetupChoice,
  setup: { readonly anthropicModel: string; readonly openaiModel: string },
): string {
  const stored = (choice === "claude_cli" ? setup.anthropicModel : setup.openaiModel).trim();
  const saved = FORMER_CLI_CLASSIFICATION_MODELS[stored] ?? stored;
  return isCliClassificationModel(choice, saved) ? saved : CLI_CLASSIFICATION_MODELS[choice][0];
}

