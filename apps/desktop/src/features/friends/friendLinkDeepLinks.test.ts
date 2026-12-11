// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  dispatchFriendLinkDeepLink,
  FRIEND_LINK_DEEP_LINK_EVENT,
  normalizeFriendLinkCode,
  parseFriendLinkDeepLink,
  readFriendLinkCodeFromEvent,
} from "./friendLinkDeepLinks";

describe("friend link deep links", () => {
  it("reads the code from drifty://friend and nothing else", () => {
    expect(parseFriendLinkDeepLink("drifty://friend?code=7K2PQ9")).toBe("7K2PQ9");
    expect(parseFriendLinkDeepLink("drifty://friend?code=7k2-pq9")).toBe("7K2PQ9");
    expect(parseFriendLinkDeepLink("drifty://team-invite?code=7K2PQ9")).toBeNull();
    expect(parseFriendLinkDeepLink("https://friend?code=7K2PQ9")).toBeNull();
    expect(parseFriendLinkDeepLink("drifty://friend")).toBeNull();
    expect(parseFriendLinkDeepLink("not a url")).toBeNull();
  });

  it("rejects codes outside the link alphabet", () => {
    expect(normalizeFriendLinkCode("7K2PQ")).toBeNull();
    expect(normalizeFriendLinkCode("7K2PQ0")).toBeNull();
    expect(normalizeFriendLinkCode("7K2PQI")).toBeNull();
    expect(normalizeFriendLinkCode("<script>")).toBeNull();
    expect(normalizeFriendLinkCode(42)).toBeNull();
  });

  it("hands a valid link to the app as an event and drops an invalid one", () => {
    const listener = vi.fn((event: Event) => readFriendLinkCodeFromEvent(event));
    window.addEventListener(FRIEND_LINK_DEEP_LINK_EVENT, listener);
    expect(dispatchFriendLinkDeepLink("drifty://friend?code=7K2PQ9")).toBe(true);
    expect(dispatchFriendLinkDeepLink("drifty://friend?code=bad")).toBe(false);
    window.removeEventListener(FRIEND_LINK_DEEP_LINK_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.results[0]?.value).toBe("7K2PQ9");
  });
});
