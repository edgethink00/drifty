import { describe, expect, it } from "vitest";
import { friendIdLabel, normalizeFriendEmail, parseFriendTag, sameFriendTag } from "./friendsAddFlow";
import { FRIENDS_FLOW_COPY_TABLES } from "./friendsAddFlowCopy";

describe("friend add flows", () => {
  it("D: reads a name#tag the way people type it", () => {
    expect(parseFriendTag("민지#4821")).toEqual({ name: "민지", tag: "4821" });
    expect(parseFriendTag(" Minji # 4821 ")).toEqual({ name: "Minji", tag: "4821" });
    expect(parseFriendTag("민지#482")).toBeNull();
    expect(parseFriendTag("#4821")).toBeNull();
    expect(parseFriendTag("민지")).toBeNull();
    expect(sameFriendTag("Minji#4821", "minji#4821")).toBe(true);
    expect(sameFriendTag("Minji#4821", "Minji#4822")).toBe(false);
  });

  it("E: accepts a plausible address only", () => {
    expect(normalizeFriendEmail(" Jiwoo@Example.com ")).toBe("jiwoo@example.com");
    expect(normalizeFriendEmail("jiwoo@example")).toBeNull();
    expect(normalizeFriendEmail("jiwoo")).toBeNull();
  });

  it("shows an ID per flow and never an address in E", () => {
    expect(friendIdLabel("a", "ari")).toBe("@ari");
    expect(friendIdLabel("c", "ari")).toBe("@ari");
    expect(friendIdLabel("d", "Ari#2048")).toBe("Ari#2048");
    expect(friendIdLabel("e", "ari@example.com")).toBeNull();
    expect(friendIdLabel("a", null)).toBeNull();
  });

  it("keeps the review copy in Korean and English with the same tokens", () => {
    const tokens = (value: string) => [...value.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
    for (const [key, english] of Object.entries(FRIENDS_FLOW_COPY_TABLES.en)) {
      const korean = FRIENDS_FLOW_COPY_TABLES.ko[key as keyof typeof FRIENDS_FLOW_COPY_TABLES.en];
      expect(korean, key).toBeTruthy();
      expect(tokens(korean), key).toEqual(tokens(english));
    }
  });
});
