import { describe, expect, it } from "vitest";

import { ENGLISH_TRANSLATIONS, KOREAN_TRANSLATIONS, type TranslationKey } from "../localization/translations";
import { SETTINGS_SEARCH_ENTRIES } from "../settings/settingsSearchCatalog";
import { CHAT_HELP_TOPICS, chatHelpGuide, chatHelpSettingIds, chatHelpTextKeys, chatHelpToolResult, parseChatHelp, renderChatHelp } from "./chatHelp";
import type { ChatToolStep } from "./chatTypes";

const korean = (key: TranslationKey) => KOREAN_TRANSLATIONS[key];
/** About four characters per token in this English text; the budgets keep every request small. */
const approxTokens = (text: string) => Math.ceil(text.length / 4);

function helpStep(topic: string, status: ChatToolStep["status"] = "done"): ChatToolStep {
  return { id: topic, name: "help", args: { topic }, status };
}

describe("Chat help", () => {
  it("names only settings that Settings search can open", () => {
    const ids = new Set(SETTINGS_SEARCH_ENTRIES.map((entry) => entry.id));
    for (const topic of CHAT_HELP_TOPICS) {
      for (const id of [...chatHelpSettingIds(topic), ...(topic.card ? [topic.card] : [])]) {
        expect(ids.has(id), topic.id + " names " + id).toBe(true);
      }
      for (const key of chatHelpTextKeys(topic)) {
        expect(key in ENGLISH_TRANSLATIONS, topic.id + " names " + key).toBe(true);
      }
    }
  });

  it("keeps one-line topics with unique ids inside the size budgets", () => {
    const ids = CHAT_HELP_TOPICS.map((topic) => topic.id);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    expect(new Set(ids).size).toBe(ids.length);
    for (const topic of CHAT_HELP_TOPICS) {
      expect(topic.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(topic.summary.length, topic.id).toBeGreaterThan(20);
      expect(topic.text).not.toContain("<!--");
      expect(approxTokens(topic.text), topic.id).toBeLessThanOrEqual(600);
    }
    expect(approxTokens(renderChatHelp(korean).index)).toBeLessThanOrEqual(800);
  });

  it("writes each setting as the menu path in the app's language", () => {
    const help = renderChatHelp(korean);
    expect(help.document).not.toContain("[[setting:");
    expect(help.document).not.toContain("[[text:");
    // Menu names come only from [[setting:]] and [[text:]], so none is typed in English by hand.
    expect(help.document).not.toMatch(/Settings →/);
    expect(help.topics.get("quiet-hours")?.text).toContain("설정 → 컴패니언 및 알림 → 조용한 시간 사용");
    expect(help.topics.get("automatic-close")?.text).toContain("**세션 중에만**");
    expect(help.index).toContain("- automatic-close: ");
    // The CLI tool server splits the same document on its topic headings.
    expect(parseChatHelp(help.document).map((topic) => topic.text)).toEqual([...help.topics.values()].map((topic) => topic.text));
  });

  it("answers a help call the way the CLI tool server does", () => {
    const help = renderChatHelp(korean);
    expect(chatHelpToolResult(help, { topic: "export-records" })).toEqual({ text: help.topics.get("export-records")?.text, isError: false });
    expect(chatHelpToolResult(help, { topic: "block-everything" })).toEqual({
      text: "Unknown help topic. Topics: " + [...help.topics.keys()].join(", "), isError: true,
    });
    expect(chatHelpToolResult(help, {})).toEqual({ text: "help needs exactly one topic", isError: true });
    expect(chatHelpToolResult(help, { topic: "chat", extra: 1 }).isError).toBe(true);
  });

  it("shows a live control the answer read about first, otherwise the first topic's setting", () => {
    expect(chatHelpGuide([helpStep("automatic-close")])).toBe("automatic_close");
    expect(chatHelpGuide([helpStep("export-records")])).toBe("export_records");
    expect(chatHelpGuide([helpStep("chat"), helpStep("quiet-hours")])).toBe("setting:settings.quietHours.enabled");
    expect(chatHelpGuide([helpStep("desktop-pet"), helpStep("automatic-close")])).toBe("automatic_close");
    expect(chatHelpGuide([helpStep("desktop-pet"), helpStep("quiet-hours")])).toBe("setting:settings.pet.show");
    expect(chatHelpGuide([helpStep("quiet-hours", "failed")])).toBeUndefined();
    expect(chatHelpGuide([{ id: "s", name: "summary", args: { day: "2026-11-30" }, status: "done" }])).toBeUndefined();
  });
});
