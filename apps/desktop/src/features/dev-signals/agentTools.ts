/**
 * Agent tool identity: display name and colour per provider key.
 *
 * These stay literal rather than joining the series palette: they are brand
 * recognition, not series encoding. A Codex run is Codex green on every day,
 * whichever tools happened to rank first.
 */
const AGENT_TOOLS: Readonly<Record<string, { readonly name: string; readonly color: string }>> = {
  codex: { name: "Codex", color: "#10a37f" },
  claude: { name: "Claude Code", color: "#d97757" },
  claude_code: { name: "Claude Code", color: "#d97757" },
  aside: { name: "Aside", color: "#7c5cff" },
  opencode: { name: "OpenCode", color: "#5b8def" },
  gemini: { name: "Gemini CLI", color: "#4285f4" },
  hermes: { name: "Hermes", color: "#c45c26" },
  openclaw: { name: "OpenClaw", color: "#3b82f6" },
  kimi: { name: "Kimi", color: "#111111" },
  pi: { name: "Pi", color: "#0f766e" },
  droid: { name: "Droid", color: "#ea580c" },
  amp: { name: "Amp", color: "#7c3aed" },
  copilot: { name: "Copilot CLI", color: "#24292f" },
  cline: { name: "Cline", color: "#2563eb" },
  roo: { name: "Roo / Kilo", color: "#db2777" },
  goose: { name: "Goose", color: "#ca8a04" },
  zed: { name: "Zed", color: "#84cc16" },
  qwen: { name: "Qwen CLI", color: "#8b5cf6" },
  kiro: { name: "Kiro", color: "#f59e0b" },
  cursor_cli: { name: "Cursor CLI", color: "#111827" },
};

const UNKNOWN_TOOL_COLOR = "#9ca3af";

export function agentToolName(provider: string): string {
  return AGENT_TOOLS[provider]?.name ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function agentToolColor(provider: string): string {
  return AGENT_TOOLS[provider]?.color ?? UNKNOWN_TOOL_COLOR;
}

