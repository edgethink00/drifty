import { describe, expect, it } from "vitest";
import { FRIENDS_FLOW_COPY_TABLES } from "./friendsAddFlowCopy";
import { buildFriendLinkUrl, readFriendsAddFlow, readFriendsLayout } from "./friendsAddFlow";

describe("friend add flows under review", () => {
  it("keeps the review copy in Korean and English with the same tokens", () => {
    const tokens = (value: string) => [...value.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
    for (const [key, english] of Object.entries(FRIENDS_FLOW_COPY_TABLES.en)) {
      const korean = FRIENDS_FLOW_COPY_TABLES.ko[key as keyof typeof FRIENDS_FLOW_COPY_TABLES.en];
      expect(korean, key).toBeTruthy();
      expect(tokens(korean), key).toEqual(tokens(english));
    }
  });

  it("uses flow A outside the browser preview and builds C's link", () => {
    expect(readFriendsAddFlow("?addFlow=c")).toBe("a");
    expect(buildFriendLinkUrl("7K2PQ9")).toBe("https://drifty.so/f/7K2PQ9");
  });

  it("keeps the current Friends page outside the browser preview", () => {
    expect(readFriendsLayout("?layout=cards")).toBe("current");
  });
});
