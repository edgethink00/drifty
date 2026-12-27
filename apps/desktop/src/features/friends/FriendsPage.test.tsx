// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import type { FriendsInviteLink, FriendsPageProps } from "./FriendsPage";
import { FriendsPage } from "./FriendsPage";
import type { FriendEntry, FriendNewsItem } from "./friendsModel";
import { friendWeekDays } from "./friendsModel";
import type { FriendsController } from "./useFriendsController";

const END = "2026-12-08";
const H = 3600;

function week(hours: readonly number[]) {
  return friendWeekDays(END).map((day, index) => ({ day, focusSeconds: Math.round((hours[index] ?? 0) * H) }));
}

function friend(id: string, name: string, hours: readonly number[], extra: Partial<FriendEntry> = {}): FriendEntry {
  return { id, displayName: name, avatarUrl: null, days: week(hours), isSelf: false, updatedAt: null, ...extra };
}

function news(item: Partial<FriendNewsItem> & Pick<FriendNewsItem, "id" | "kind" | "value">): FriendNewsItem {
  return {
    friendId: "minji",
    isMine: false,
    displayName: "Minji",
    avatarUrl: null,
    detail: null,
    eventDate: END,
    updatedAt: "2026-12-08T09:00:00Z",
    myReaction: null,
    reactions: [],
    reactors: null,
    ...item,
  };
}

function controller(overrides: Partial<FriendsController> = {}): FriendsController {
  return {
    status: "ready",
    addFlow: "a",
    friends: [friend("minji", "Minji", [3, 3, 3, 3]), friend("seoyeon", "Seoyeon", [2, 2, 2]), friend("junho", "Junho", [1])],
    suggestions: [],
    requests: [],
    news: [],
    me: { handle: "ari", acceptsRequests: true },
    friendLink: null,
    pendingLink: null,
    previewSelf: null,
    reload: vi.fn(),
    addFriend: vi.fn(async () => ({ kind: "done" as const, status: "requested" as const, friendId: "r1", displayName: null, target: { kind: "handle" as const, handle: "hana" } })),
    regenerateFriendLink: vi.fn(async () => true),
    acceptPendingLink: vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "ari", displayName: "Ari" })),
    dismissPendingLink: vi.fn(),
    acceptSuggestion: vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "ari", displayName: "Ari" })),
    dismissSuggestion: vi.fn(async () => true),
    respondRequest: vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" })),
    cancelRequest: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    setPreferences: vi.fn(async () => true),
    react: vi.fn(async () => true),
    ...overrides,
  };
}

const INVITE: FriendsInviteLink = { url: "https://drifty.so/gift/#pass=DRIFTY-3F9A2C7B1D", durationDays: 30, state: "ready", onCreate: null };

function renderPage(props: Partial<FriendsPageProps> = {}) {
  const pageProps: FriendsPageProps = {
    controller: controller(),
    self: { displayName: "Ari", avatarUrl: null, days: week([2, 2, 2, 2, 2]) },
    windowEndDay: END,
    usualWeekSeconds: null,
    communityModels: { daily: null, weekly: null },
    invite: INVITE,
    reactionsSeenAt: null,
    onSignIn: vi.fn(),
    ...props,
  };
  render(
    <LocalizationTestProvider language="en">
      <FriendsPage {...pageProps} />
    </LocalizationTestProvider>,
  );
  return pageProps;
}

function boardRows(): string[] {
  const board = document.querySelector(".fr-rows");
  if (!(board instanceof HTMLElement)) throw new Error("no board");
  return within(board).getAllByRole("listitem").map((row) => row.textContent ?? "");
}

describe("FriendsPage", () => {
  afterEach(cleanup);

  it("earlier page: ranks the person among friends and compares first with the friend just above", () => {
    renderPage({ layout: "current" });
    expect(boardRows()).toEqual([
      expect.stringContaining("Minji"),
      expect.stringContaining("Ari (you)"),
      expect.stringContaining("Seoyeon"),
      expect.stringContaining("Junho"),
      expect.stringContaining("Invite a friend"),
    ]);
    expect(screen.getByRole("heading", { name: "You and Minji" })).toBeTruthy();
    expect(screen.getByText("Minji is 2h ahead")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Seoyeon/, pressed: false }));
    expect(screen.getByRole("heading", { name: "You and Seoyeon" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Seoyeon/, pressed: true })).toBeTruthy();
  });

  it("earlier page: switches the board to today, the last of the seven days", () => {
    renderPage({ layout: "current",
      controller: controller({ friends: [friend("minji", "Minji", [5, 5, 5, 5, 5, 5, 0.5]), friend("seoyeon", "Seoyeon", [0, 0, 0, 0, 0, 0, 3])] }),
      self: { displayName: "Ari", avatarUrl: null, days: week([1, 1, 1, 1, 1, 1, 2]) },
    });
    expect(boardRows()[0]).toContain("Minji");
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { name: "Focus today" })).toBeTruthy();
    expect(boardRows().slice(0, 3)).toEqual([
      expect.stringContaining("Seoyeon"),
      expect.stringContaining("Ari (you)"),
      expect.stringContaining("Minji"),
    ]);
  });

  it("earlier page: states that friends see only daily focus totals", () => {
    renderPage({ layout: "current" });
    expect(screen.getByText("Friends see only each other's daily focus totals. Apps and sites stay private.")).toBeTruthy();
  });

  it("earlier page: offers the invite link and adding by ID or email while there are no friends", () => {
    renderPage({ layout: "current", controller: controller({ friends: [] }) });
    expect(screen.getByText("No friends yet")).toBeTruthy();
    expect(boardRows()).toEqual([expect.stringContaining("Ari (you)@ari"), expect.stringContaining("Invite a friend")]);
    fireEvent.click(screen.getByRole("button", { name: "Invite a friend" }));
    const invite = screen.getByRole("dialog", { name: "Invite a friend" });
    expect((within(invite).getByLabelText("Invite link") as HTMLInputElement).value).toBe(INVITE.url);
    expect(invite.textContent).toContain("Friends already on Drifty add you by your ID @ari or email");
    fireEvent.click(within(invite).getByRole("button", { name: "Add by ID or email" }));
    expect(screen.getByRole("dialog", { name: "Add friend" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Invite a friend" })).toBeNull();
  });

  it("sends a request by ID or email and names what was typed, not who it reached", async () => {
    const addFriend = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "not_found", friendId: null, displayName: null, target: { kind: "handle", handle: "nobody" } })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r1", displayName: null, target: { kind: "handle", handle: "hana" } })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r2", displayName: null, target: { kind: "email", email: "jun@example.com" } });
    renderPage({ controller: controller({ addFriend }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const dialog = screen.getByRole("dialog", { name: "Add friend" });
    expect(within(dialog).queryByText("Your ID")).toBeNull();
    const input = within(dialog).getByLabelText("Friend's ID or email");
    fireEvent.change(input, { target: { value: "@Nobody" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("No one has the ID @nobody.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "hana" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(addFriend).toHaveBeenLastCalledWith("hana");
    const sent = await screen.findByRole("status", { name: "Friend request sent to @hana" });
    expect(sent.textContent).toContain("Friend request sent");
    expect(sent.textContent).toContain("@hana · you'll be friends once they accept");
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    fireEvent.change(screen.getByLabelText("Friend's ID or email"), { target: { value: "Jun@Example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("status", { name: "Friend request sent to jun@example.com" })).textContent).toContain("jun@example.com · you'll be friends once they accept");
  });

  it("checks the typed ID or email before sending", async () => {
    const addFriend = vi.fn(async () => ({ kind: "invalid" as const }));
    renderPage({ controller: controller({ addFriend }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    fireEvent.change(screen.getByLabelText("Friend's ID or email"), { target: { value: "a@b" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText(/Enter an ID \(3–20 lowercase letters/u)).toBeTruthy();
  });

  it("earlier page: answers an incoming request and lists an outgoing one until it is accepted or cancelled", async () => {
    const respondRequest = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" }));
    const cancelRequest = vi.fn(async () => true);
    renderPage({ layout: "current",
      controller: controller({
        requests: [
          { id: "in1", direction: "incoming", displayName: "Hana", handle: "hana", avatarUrl: null, createdAt: null },
          { id: "out1", direction: "outgoing", displayName: "@doyun", handle: "doyun", avatarUrl: null, createdAt: null, source: "handle" },
          { id: "out2", direction: "outgoing", displayName: "jun@example.com", handle: null, avatarUrl: null, createdAt: null, source: "email" },
        ],
        respondRequest,
        cancelRequest,
      }),
    });
    expect(screen.getByText("Hana sent you a friend request")).toBeTruthy();
    expect(boardRows()).toContainEqual(expect.stringContaining("@doyunRequest sent · waiting for them to accept"));
    expect(boardRows()).toContainEqual(expect.stringContaining("jun@example.comRequest sent · waiting for them to accept"));
    expect(screen.getByText("@hana")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the request to @doyun" }));
    await waitFor(() => expect(cancelRequest).toHaveBeenCalledWith("out1"));
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(respondRequest).toHaveBeenCalledWith("in1", true));
    expect(await screen.findByText("You and Hana are now friends")).toBeTruthy();
  });

  it("hides my focus from one friend or turns off their notifications from the row menu", async () => {
    const setPreferences = vi.fn(async () => true);
    renderPage({ controller: controller({ setPreferences }) });
    fireEvent.click(screen.getByRole("button", { name: "More for Minji" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide my focus from Minji" }));
    await waitFor(() => expect(setPreferences).toHaveBeenCalledWith("minji", { hideMyFocus: true }));
    expect(await screen.findByText("Minji no longer sees your focus or news.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More for Minji" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Turn off notifications from Minji" }));
    await waitFor(() => expect(setPreferences).toHaveBeenCalledWith("minji", { muteNews: true }));
  });

  it("asks before removing a friend", async () => {
    const remove = vi.fn(async () => true);
    renderPage({ controller: controller({ remove }) });
    fireEvent.click(screen.getByRole("button", { name: "More for Junho" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove friend" }));
    const dialog = screen.getByRole("dialog", { name: "Remove Junho as a friend?" });
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("junho"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("earlier page: warns when only the friend is left to keep a streak today", () => {
    renderPage({ layout: "current",
      controller: controller({ friends: [friend("minji", "Minji", [2, 2, 2, 2, 2, 2, 0.5], { streakDays: 12, streakToday: false, updatedAt: "2026-12-08T09:00:00Z" })] }),
      self: { displayName: "Ari", avatarUrl: null, days: week([2, 2, 2, 2, 2, 2, 1.5]) },
    });
    expect(screen.getByRole("heading", { name: "12 days in a row" })).toBeTruthy();
    expect(screen.getByText("Only Minji left today · it breaks when today ends")).toBeTruthy();
  });

  it("earlier page: sends a clap with a plain press, picks another reaction, and shows who reacted to my news", async () => {
    const react = vi.fn(async () => true);
    renderPage({ layout: "current",
      controller: controller({
        react,
        news: [
          news({ id: "n1", kind: "daily_focus", value: 5 }),
          news({
            id: "n2",
            kind: "focus_run",
            value: 96,
            detail: 7,
            isMine: true,
            friendId: null,
            displayName: "Ari",
            reactions: [{ reaction: "clap", count: 2 }, { reaction: "fire", count: 1 }],
            reactors: [
              { friendId: "minji", name: "Minji", reaction: "fire", at: "2026-12-08T08:00:00Z" },
              { friendId: "seoyeon", name: "Seoyeon", reaction: "clap", at: "2026-12-08T07:00:00Z" },
              { friendId: "junho", name: "Junho", reaction: "clap", at: "2026-12-08T06:00:00Z" },
            ],
          }),
        ],
      }),
    });
    expect(screen.getByText("Minji passed 5 hours of focus in a day")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send Clap" }));
    expect(react).toHaveBeenLastCalledWith("n1", "clap");
    fireEvent.click(screen.getByRole("button", { name: "On fire" }));
    expect(react).toHaveBeenLastCalledWith("n1", "fire");
    expect(screen.getByText("Your longest focus in 7 days")).toBeTruthy();
    expect(screen.getByText(/Minji .* · Seoyeon .* · Junho/u)).toBeTruthy();
    expect(screen.getByText("Minji, Seoyeon and 1 more reacted to your news")).toBeTruthy();
  });

  it("lets someone who came through an invite become friends", async () => {
    const acceptSuggestion = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "ari", displayName: "Ari" }));
    renderPage({ controller: controller({ friends: [], suggestions: [{ id: "s1", displayName: "Ari", avatarUrl: null, createdAt: null }], acceptSuggestion }) });
    expect(screen.getByText("You joined through Ari's invite")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Become friends" }));
    await waitFor(() => expect(acceptSuggestion).toHaveBeenCalledWith("s1"));
  });

  it("asks a signed-out person to sign in and shows no board", () => {
    const props = renderPage({ controller: controller({ status: "signed-out", friends: [] }) });
    expect(document.querySelector(".fr-rows")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(props.onSignIn).toHaveBeenCalled();
  });

  describe("add flows under review", () => {
    it("C: a friend link that opened the app becomes a friendship with one press", async () => {
      const acceptPendingLink = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "link-ari", displayName: "Ari" }));
      renderPage({
        controller: controller({
          addFlow: "c",
          me: null,
          pendingLink: { code: "7K2PQ9", status: "ready", owner: { displayName: "Ari", handle: "ari", avatarUrl: null } },
          acceptPendingLink,
        }),
      });
      expect(screen.getByText("Become friends with Ari")).toBeTruthy();
      expect(screen.getByText("@ari")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Become friends" }));
      await waitFor(() => expect(acceptPendingLink).toHaveBeenCalledTimes(1));
      expect(await screen.findByText("You and Ari are now friends")).toBeTruthy();
    });

    it("C: a stopped link says so and offers nothing to accept", () => {
      const dismissPendingLink = vi.fn();
      renderPage({ controller: controller({ addFlow: "c", pendingLink: { code: "ZZZZZZ", status: "invalid", owner: null }, dismissPendingLink }) });
      expect(screen.getByText("This link no longer works")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Become friends" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      expect(dismissPendingLink).toHaveBeenCalled();
    });

    it("C: the invite is the friend link, with a way to make a new one", () => {
      renderPage({ controller: controller({ addFlow: "c", friendLink: { code: "7K2PQ9", url: "https://drifty.so/f/7K2PQ9" } }) });
      fireEvent.click(screen.getByRole("button", { name: "Invite" }));
      expect((screen.getByLabelText("Your friend link") as HTMLInputElement).value).toBe("https://drifty.so/f/7K2PQ9");
      expect(screen.getByRole("button", { name: "Make a new link" })).toBeTruthy();
    });

    it("earlier page: B: warns about a request from someone with no mutual friends", () => {
      renderPage({ layout: "current",
        controller: controller({
          addFlow: "b",
          requests: [
            { id: "r1", direction: "incoming", displayName: "Hana", handle: "hana", avatarUrl: null, createdAt: null, source: "handle", mutualFriends: ["Minji"] },
            { id: "r2", direction: "incoming", displayName: "Jay", handle: "jay_77", avatarUrl: null, createdAt: null, source: "handle", mutualFriends: [] },
          ],
        }),
      });
      expect(screen.getByText("1 mutual friends · Minji")).toBeTruthy();
      expect(screen.getAllByText("No mutual friends. Make sure you know them before accepting.")).toHaveLength(1);
    });

    it("earlier page: shows that a request came by email", () => {
      renderPage({ layout: "current",
        controller: controller({
          requests: [{ id: "r1", direction: "incoming", displayName: "Mina", handle: "mina", avatarUrl: null, createdAt: null, source: "email" }],
        }),
      });
      expect(screen.getByText("@mina · Sent to your email")).toBeTruthy();
    });
  });

  describe("the tab cut to what it needs", () => {
    const requests = [
      { id: "in1", direction: "incoming" as const, displayName: "Hana", handle: "hana", avatarUrl: null, createdAt: null },
      { id: "out1", direction: "outgoing" as const, displayName: "@doyun", handle: "doyun", avatarUrl: null, createdAt: null, source: "handle" as const },
    ];

    it("one number per person beside the news; an incoming request is one line, sent ones wait in the add dialog", () => {
      renderPage({ controller: controller({ requests }) });
      const list = document.querySelector(".frx-people");
      if (!(list instanceof HTMLElement)) throw new Error("no list");
      expect(within(list).getAllByRole("listitem")).toHaveLength(4);
      expect(screen.queryByRole("img")).toBeNull();
      expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
      expect(screen.getByText("Accept to see each other's daily focus totals. Apps and sites stay private.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Cancel the request to @doyun" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
      expect(within(screen.getByRole("dialog", { name: "Add friend" })).getByRole("button", { name: "Cancel the request to @doyun" })).toBeTruthy();
    });

    it("shows only the chosen period: this week's totals, then today's", () => {
      renderPage({ controller: controller({ friends: [friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5])] }) });
      const rows = () => [...document.querySelectorAll(".frx-person")].map((row) => row.textContent);
      expect(rows()).toEqual([expect.stringContaining("12h 30m"), expect.stringContaining("10h")]);
      fireEvent.click(screen.getByRole("button", { name: "Today" }));
      expect(rows()).toEqual([expect.stringContaining("Minji30m"), expect.stringContaining("You0m")]);
    });

    it("marks a friend the person hides from and a total that has gone stale", () => {
      renderPage({ controller: controller({ friends: [friend("minji", "Minji", [3], { hidesMyFocus: true, updatedAt: "2020-01-02T09:00:00Z" })] }) });
      expect(screen.getByText("Your focus is hidden")).toBeTruthy();
      expect(screen.getByText("Updated Jan 2")).toBeTruthy();
      expect(document.querySelector(".frx-person__time.is-stale")).toBeTruthy();
    });

    it("no friends shows one empty state", () => {
      renderPage({ controller: controller({ friends: [] }) });
      expect(screen.getByText("No friends yet")).toBeTruthy();
    });

    it("quiet looks: one mark and one figure a person, for the chosen period only", () => {
      for (const layout of ["panels", "orbs", "bars", "ticks", "dots"] as const) {
        renderPage({ layout, controller: controller({ friends: [friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5])] }) });
        const people = () => [...document.querySelectorAll(".frc > li")].map((row) => row.textContent);
        expect(people(), layout).toEqual([expect.stringContaining("12h 30m"), expect.stringContaining("10h")]);
        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        expect(people(), layout).toEqual([expect.stringContaining("30m"), expect.stringContaining("0m")]);
        cleanup();
      }
    });

    it("quiet looks: no friends leaves an empty place with the invite in it", () => {
      renderPage({ layout: "orbs", controller: controller({ friends: [] }) });
      expect(document.querySelectorAll(".frc > li")).toHaveLength(2);
      expect(document.querySelector(".frc-open button")).toBeTruthy();
    });

    it("composed looks: one place and one figure a person, for the chosen period only", () => {
      for (const layout of ["covers", "threads"] as const) {
        renderPage({ layout, controller: controller({ friends: [friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5])] }) });
        const people = () => [...document.querySelectorAll(".frl-stage li")].map((row) => row.textContent);
        expect(people(), layout).toEqual([expect.stringContaining("12h 30m"), expect.stringContaining("10h")]);
        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        expect(people(), layout).toEqual([expect.stringContaining("30m"), expect.stringContaining("0m")]);
        cleanup();
      }
    });

    it("composed looks: no friends fills the picture with you and the invite", () => {
      for (const layout of ["covers", "threads"] as const) {
        renderPage({ layout, controller: controller({ friends: [] }) });
        expect(document.querySelectorAll(".frl-stage li"), layout).toHaveLength(1);
        expect(document.querySelectorAll(".frl-invite button"), layout).toHaveLength(2);
        cleanup();
      }
    });

    it("dry looks: one place and one figure a person, for the chosen period only", () => {
      for (const layout of ["panes", "cells", "names"] as const) {
        renderPage({ layout, controller: controller({ friends: [friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5])] }) });
        const people = () => [...document.querySelectorAll(".frd-rule")].map((row) => row.textContent);
        expect(people(), layout).toEqual([expect.stringContaining("12h 30m"), expect.stringContaining("10h")]);
        fireEvent.click(screen.getByRole("button", { name: "Today" }));
        expect(people(), layout).toEqual([expect.stringContaining("30m"), expect.stringContaining("0m")]);
        cleanup();
      }
    });

    it("dry looks: no friends leaves you and the invite", () => {
      for (const layout of ["panes", "cells", "names"] as const) {
        renderPage({ layout, controller: controller({ friends: [] }) });
        expect(document.querySelectorAll(".frd-rule"), layout).toHaveLength(1);
        expect(document.querySelectorAll(".frd-invite button"), layout).toHaveLength(2);
        cleanup();
      }
    });

    it("dry panes: opens on a friend, and a press shows that person instead", () => {
      renderPage({ layout: "panes", controller: controller({ friends: [friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5]), friend("jun", "Jun", [1, 0, 0, 0, 0, 0, 0])] }) });
      const shown = () => document.querySelector(".frd-who b")?.textContent;
      expect(shown()).toBe("Minji");
      fireEvent.click(screen.getByRole("button", { name: /Jun/u }));
      expect(shown()).toBe("Jun");
    });
  });
});
