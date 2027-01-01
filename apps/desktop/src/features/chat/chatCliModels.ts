import type { ChatProvider } from "./chatTypes";

/** Reasoning effort both agent CLIs accept: Codex's model_reasoning_effort and Claude Code's --effort. */
export const CHAT_CLI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ChatCliEffort = (typeof CHAT_CLI_EFFORTS)[number];

/**
 * Effort names stay in English in every language, as in the Codex app: its
 * English edition says Light, Medium, High, Extra High and Max, and its Korean
 * edition keeps Light to Extra High in English (ChatGPT.app strings, 2026-10).
 * The menu lists the names alone, without hints.
 */
export const CHAT_CLI_EFFORT_LABELS: Readonly<Record<ChatCliEffort, string>> = {
  low: "Light",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

export type ChatCliModelHint = "everyday" | "smartest" | "fast" | "balanced" | "deeper";

export type ChatCliModel = {
  /** Passed to the CLI as is: Codex -m, Claude Code --model. */
  readonly id: string;
  readonly label: string;
  readonly hint: ChatCliModelHint;
};

/**
 * Models offered per agent CLI; the composer starts at CHAT_CLI_DEFAULTS. Codex's are the
 * newest of each line in its bundled catalog (codex debug models --bundled,
 * codex-cli 0.177). Claude Code gets full model ids, because its aliases lag
 * behind: claude-code 2.1.215 resolves opus to claude-opus-4-8 and haiku to
 * claude-haiku-4-5, so a versioned label would not name the model that answers.
 *
 * Measured 2027-01-01 with installed CLIs: GPT-6.2-Sol and GPT-6.3-Astra need
 * codex-cli 0.166 and Fable 5.2 needs claude-code 2.1.290; Sonnet 5.6 and
 * Opus 5.6 already answer on 2.1.215. An older CLI, or a plan without the
 * model, fails with the CLI's own message.
 */
export const CHAT_CLI_MODELS: Readonly<Record<ChatProvider, readonly ChatCliModel[]>> = {
  codex: [
    { id: "gpt-6.2-sol", label: "GPT-6.2-Sol", hint: "everyday" },
    { id: "gpt-6.3-astra", label: "GPT-6.3-Astra", hint: "smartest" },
    { id: "gpt-6-luna", label: "GPT-6-Luna", hint: "fast" },
  ],
  claude: [
    { id: "claude-sonnet-5-6", label: "Sonnet 5.6", hint: "balanced" },
    { id: "claude-opus-5-6", label: "Opus 5.6", hint: "deeper" },
    { id: "claude-fable-5-2", label: "Fable 5.2", hint: "smartest" },
    { id: "claude-haiku-5-5", label: "Haiku 5.5", hint: "fast" },
  ],
};

/** Choices remembered by earlier versions, mapped to the current model of the same line. */
export const CHAT_CLI_FORMER_MODEL_IDS: Readonly<Record<ChatProvider, Readonly<Record<string, string>>>> = {
  codex: {
    "gpt-6.1-sol": "gpt-6.2-sol",
    "gpt-6-astra": "gpt-6.3-astra",
  },
  claude: {
    "claude-sonnet-5-5": "claude-sonnet-5-6",
    "claude-opus-5-5": "claude-opus-5-6",
    "claude-fable-5-1": "claude-fable-5-2",
    // Aliases remembered before the composer named versions.
    sonnet: "claude-sonnet-5-6",
    opus: "claude-opus-5-6",
    fable: "claude-fable-5-2",
    haiku: "claude-haiku-5-5",
  },
};

/** An omitted model or effort lets the CLI choose. */
export type ChatCliChoice = {
  readonly model?: string;
  readonly effort?: ChatCliEffort;
};

export type ChatCliSelection = { readonly model: string; readonly effort: ChatCliEffort };

export const CODEX_AUTOMATIC_MODEL = "automatic";
export const LEGACY_CODEX_DEFAULT_MODEL = "gpt-6.1-sol";

export function isChatCliModelSelection(provider: ChatProvider, model: string): boolean {
  return (provider === "codex" && model === CODEX_AUTOMATIC_MODEL)
    || CHAT_CLI_MODELS[provider].some((option) => option.id === model);
}

/** Codex chooses its own model. Claude Code starts with Sonnet to keep
 * record questions light. Both use the effort selected in the composer. */
export const CHAT_CLI_DEFAULTS: Readonly<Record<ChatProvider, ChatCliSelection>> = {
  codex: { model: CODEX_AUTOMATIC_MODEL, effort: "medium" },
  claude: { model: "claude-sonnet-5-6", effort: "medium" },
};

/** A model id is one plain argument: never empty, never read as a flag, no spaces or quotes. */
export function isChatCliModelId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/.test(value);
}

export function isChatCliEffort(value: unknown): value is ChatCliEffort {
  return typeof value === "string" && (CHAT_CLI_EFFORTS as readonly string[]).includes(value);
}
