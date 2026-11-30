import type { TranslationKey } from "../localization/translations";
import { SETTINGS_SEARCH_ENTRIES, SETTINGS_SECTION_LABELS } from "../settings/settingsSearchCatalog";
import source from "./chat-help.md?raw";
import type { ChatToolResult } from "./chatClient";
import type { ChatGuide } from "./chatOutcome";
import type { ChatToolStep } from "./chatTypes";

/** One "## topic-id" section of chat-help.md. */
export type ChatHelpTopic = {
  readonly id: string;
  /** The section's first line, sent with every request as the topic index. */
  readonly summary: string;
  /** The setting shown under an answer that used this topic. */
  readonly card: string | null;
  /** The section without its comments, as the help tool returns it. */
  readonly text: string;
};

/** Chat help in one language: the index for the instructions and each topic for the help tool. */
export type ChatHelp = {
  readonly index: string;
  /** Every topic, as the file the CLI tool server reads. */
  readonly document: string;
  readonly topics: ReadonlyMap<string, ChatHelpTopic>;
};

const COMMENT = /<!--[\s\S]*?-->\n?/g;
const SETTING_REFERENCE = /\[\[setting:([^\]]+)\]\]/g;
const TEXT_REFERENCE = /\[\[text:([^\]]+)\]\]/g;
/** Ends every topic the help tool returns, since the model tends to mirror the guide's lists. */
const REPLY_NOTE = "Reply note: answer only what was asked, in two or three short sentences without headings. The setting shown under the answer carries the details.";

export function parseChatHelp(markdown: string): ChatHelpTopic[] {
  return markdown.split(/^(?=## )/m).filter((part) => part.startsWith("## ")).map((part) => {
    const text = part.replace(COMMENT, "").trim();
    const [heading, summary = ""] = text.split("\n");
    return {
      id: heading.slice(3).trim(),
      summary: summary.trim(),
      card: /<!-- card: (\S+) -->/.exec(part)?.[1] ?? null,
      text,
    };
  });
}

export const CHAT_HELP_TOPICS = parseChatHelp(source);

/** Every [[setting:ID]] a topic names. */
export function chatHelpSettingIds(topic: ChatHelpTopic): string[] {
  return [...topic.text.matchAll(SETTING_REFERENCE)].map((match) => match[1]);
}

/** Every [[text:KEY]] a topic names: an option or button label written as the app shows it. */
export function chatHelpTextKeys(topic: ChatHelpTopic): string[] {
  return [...topic.text.matchAll(TEXT_REFERENCE)].map((match) => match[1]);
}

/** Settings → section → setting, as the app shows them in its language. */
export function chatHelpSettingPath(id: string, t: (key: TranslationKey) => string): string {
  const entry = SETTINGS_SEARCH_ENTRIES.find((candidate) => candidate.id === id);
  if (!entry) return id;
  return [t("common.settings"), t(SETTINGS_SECTION_LABELS[entry.section]), t(entry.titleKey)].join(" → ");
}

export function renderChatHelp(t: (key: TranslationKey) => string, topics: readonly ChatHelpTopic[] = CHAT_HELP_TOPICS): ChatHelp {
  const rendered = topics.map((topic) => ({
    ...topic,
    text: topic.text
      .replace(SETTING_REFERENCE, (_match, id: string) => chatHelpSettingPath(id, t))
      .replace(TEXT_REFERENCE, (_match, key: string) => t(key as TranslationKey)) + "\n\n" + REPLY_NOTE,
  }));
  return {
    index: rendered.map((topic) => "- " + topic.id + ": " + topic.summary).join("\n"),
    document: rendered.map((topic) => topic.text).join("\n\n") + "\n",
    topics: new Map(rendered.map((topic) => [topic.id, topic])),
  };
}

/**
 * What the help tool returns for one call. The CLI tool server (tracker
 * mcp.py) answers Codex and Claude Code the same way from help.document;
 * this answers Drifty Cloud, whose tool calls the app runs itself.
 */
export function chatHelpToolResult(help: ChatHelp, args: Readonly<Record<string, unknown>>): ChatToolResult {
  const topic = args.topic;
  if (Object.keys(args).length !== 1 || typeof topic !== "string") return { text: "help needs exactly one topic", isError: true };
  const found = help.topics.get(topic.trim());
  if (!found) return { text: "Unknown help topic. Topics: " + [...help.topics.keys()].join(", "), isError: true };
  return { text: found.text, isError: false };
}

/** The live controls Chat already shows; any other setting gets the default card. */
function guideForSetting(id: string): ChatGuide {
  if (id === "settings.notifications.extreme") return "automatic_close";
  if (id === "settings.privacy.exportTitle") return "export_records";
  return `setting:${id}`;
}

/**
 * The card under an answer: of the topics Chat read with help, a live control
 * (Automatic close, Export) first, otherwise the first topic's setting.
 */
export function chatHelpGuide(steps: readonly ChatToolStep[], topics: readonly ChatHelpTopic[] = CHAT_HELP_TOPICS): ChatGuide | undefined {
  const guides = steps
    .filter((step) => step.name === "help" && step.status === "done")
    .map((step) => topics.find((topic) => topic.id === step.args.topic)?.card)
    .filter((card): card is string => Boolean(card))
    .map(guideForSetting);
  return guides.find((guide) => !guide.startsWith("setting:")) ?? guides[0];
}
