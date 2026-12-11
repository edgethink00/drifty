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
    handleChangeAvailableAt: null,
    requestScope: "everyone",
    friendLink: null,
    pendingLink: null,
    previewSelf: null,
    reload: vi.fn(),
    addByHandle: vi.fn(async () => ({ kind: "done" as const, status: "requested" as const, friendId: "hana", displayName: "Hana" })),
    changeHandle: vi.fn(async () => ({ kind: "done" as const, status: "ok" as const, handle: "ari.k" })),
    checkHandle: vi.fn(async () => ({ kind: "done" as const, status: "ok" as const, handle: "ari.k" })),
    setAcceptsRequests: vi.fn(async () => true),
    setRequestScope: vi.fn(async () => true),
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

  it("ranks the person among friends and compares first with the friend just above", () => {
    renderPage();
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

  it("switches the board to today, the last of the seven days", () => {
    renderPage({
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

  it("states that friends see only daily focus totals", () => {
    renderPage();
    expect(screen.getByText("Friends see only each other's daily focus totals. Apps and sites stay private.")).toBeTruthy();
  });

  it("offers the invite link and adding by ID while there are no friends", () => {
    renderPage({ controller: controller({ friends: [] }) });
    expect(screen.getByText("No friends yet")).toBeTruthy();
    expect(boardRows()).toEqual([expect.stringContaining("Ari (you)@ari"), expect.stringContaining("Invite a friend")]);
    fireEvent.click(screen.getByRole("button", { name: "Invite a friend" }));
    const invite = screen.getByRole("dialog", { name: "Invite a friend" });
    expect((within(invite).getByLabelText("Invite link") as HTMLInputElement).value).toBe(INVITE.url);
    expect(invite.textContent).toContain("Friends already on Drifty add you by your ID @ari");
    fireEvent.click(within(invite).getByRole("button", { name: "Add by ID" }));
    expect(screen.getByRole("dialog", { name: "Add friend" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Invite a friend" })).toBeNull();
  });

  it("sends a request by ID and explains an ID nobody has", async () => {
    const addByHandle = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "not_found", friendId: null, displayName: null })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r1", displayName: "Hana" });
    renderPage({ controller: controller({ addByHandle }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const input = screen.getByLabelText("Friend's ID");
    fireEvent.change(input, { target: { value: "@Nobody" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("No one has the ID @nobody.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "hana" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(addByHandle).toHaveBeenLastCalledWith("hana");
    expect(screen.getByRole("status").textContent).toBe("Request sent to Hana. They join your list once they accept.");
  });

  it("shows my ID to copy, changes it, and turns requests by ID off", async () => {
    const changeHandle = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "taken", handle: null })
      .mockResolvedValueOnce({ kind: "done", status: "ok", handle: "ari.k" });
    const setAcceptsRequests = vi.fn(async () => true);
    renderPage({ controller: controller({ changeHandle, setAcceptsRequests }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const dialog = screen.getByRole("dialog", { name: "Add friend" });
    expect(within(dialog).getByText("@ari")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Change" }));
    const field = within(dialog).getByLabelText("New ID");
    fireEvent.change(field, { target: { value: "minji" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("@minji is already taken.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "Ari.K" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Your ID is now @ari.k.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Let people send friend requests to my ID/ }));
    await waitFor(() => expect(setAcceptsRequests).toHaveBeenCalledWith(false));
  });

  it("answers an incoming request and lists an outgoing one until it is accepted or cancelled", async () => {
    const respondRequest = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" }));
    const cancelRequest = vi.fn(async () => true);
    renderPage({
      controller: controller({
        requests: [
          { id: "in1", direction: "incoming", displayName: "Hana", handle: "hana", avatarUrl: null, createdAt: null },
          { id: "out1", direction: "outgoing", displayName: "Doyun", handle: "doyun", avatarUrl: null, createdAt: null },
        ],
        respondRequest,
        cancelRequest,
      }),
    });
    expect(screen.getByText("Hana sent you a friend request")).toBeTruthy();
    expect(boardRows()).toContainEqual(expect.stringContaining("@doyun · Request sent · waiting for them to accept"));
    expect(screen.getByText("@hana")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the request to Doyun" }));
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

  it("warns when only the friend is left to keep a streak today", () => {
    renderPage({
      controller: controller({ friends: [friend("minji", "Minji", [2, 2, 2, 2, 2, 2, 0.5], { streakDays: 12, streakToday: false, updatedAt: "2026-12-08T09:00:00Z" })] }),
      self: { displayName: "Ari", avatarUrl: null, days: week([2, 2, 2, 2, 2, 2, 1.5]) },
    });
    expect(screen.getByRole("heading", { name: "12 days in a row" })).toBeTruthy();
    expect(screen.getByText("Only Minji left today · it breaks when today ends")).toBeTruthy();
  });

  it("sends a clap with a plain press, picks another reaction, and shows who reacted to my news", async () => {
    const react = vi.fn(async () => true);
    renderPage({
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
    it("says an automatic ID came from the sign-in email until it is changed", async () => {
      const changeHandle = vi.fn(async () => ({ kind: "done" as const, status: "ok" as const, handle: "ari.k" }));
      renderPage({ controller: controller({ me: { handle: "ari.shin_1", acceptsRequests: true, automatic: true }, changeHandle }) });
      fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
      expect(within(screen.getByRole("dialog")).getByText("@ari.shin_1")).toBeTruthy();
      expect(screen.getByText("Made from your sign-in email before the @. Friends see it, so change it if you like.")).toBeTruthy();
      cleanup();
      renderPage({ controller: controller({ me: { handle: "ari.k", acceptsRequests: true, automatic: false } }) });
      fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
      expect(screen.queryByText("Made from your sign-in email before the @. Friends see it, so change it if you like.")).toBeNull();
    });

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

    it("C: without an ID the add dialog offers to make one, and the invite is the friend link", async () => {
      const changeHandle = vi.fn(async () => ({ kind: "done" as const, status: "ok" as const, handle: "ari.shin" }));
      renderPage({ controller: controller({ addFlow: "c", me: null, changeHandle, friendLink: { code: "7K2PQ9", url: "https://drifty.so/f/7K2PQ9" } }) });
      fireEvent.click(screen.getByRole("button", { name: "Add by ID" }));
      expect(screen.getByText("No ID yet")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Create ID" }));
      fireEvent.change(screen.getByLabelText("New ID"), { target: { value: "Ari.Shin" } });
      fireEvent.submit(screen.getByLabelText("New ID").closest("form") as HTMLFormElement);
      await waitFor(() => expect(changeHandle).toHaveBeenCalledWith("Ari.Shin"));
      fireEvent.click(screen.getByRole("button", { name: "Send friend link" }));
      expect((screen.getByLabelText("Your friend link") as HTMLInputElement).value).toBe("https://drifty.so/f/7K2PQ9");
      expect(screen.getByRole("button", { name: "Make a new link" })).toBeTruthy();
    });

    it("B: warns about a request from someone with no mutual friends", () => {
      renderPage({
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

    it("B: asks for an ID the first time Friends opens without one", () => {
      renderPage({ controller: controller({ addFlow: "b", me: null, friends: [] }) });
      expect(screen.getByRole("dialog", { name: "Choose the ID friends will see" })).toBeTruthy();
    });

    it("D and E: IDs read as name#tag, and E never shows an address for friends", () => {
      renderPage({
        controller: controller({
          addFlow: "d",
          me: { handle: "Ari#2048", acceptsRequests: true },
          requests: [{ id: "r1", direction: "incoming", displayName: "Hana", handle: "Hana#7310", avatarUrl: null, createdAt: null, source: "tag" }],
        }),
      });
      expect(screen.getByText("Hana#7310 · Sent to your name#tag")).toBeTruthy();
      expect(screen.getByText("Ari#2048")).toBeTruthy();
      cleanup();
      renderPage({
        controller: controller({
          addFlow: "e",
          me: { handle: "ari@example.com", acceptsRequests: true },
          requests: [{ id: "r1", direction: "incoming", displayName: "Hana", handle: null, avatarUrl: null, createdAt: null, source: "email" }],
        }),
      });
      expect(screen.getByText("Sent to your email")).toBeTruthy();
      expect(screen.queryByText("ari@example.com")).toBeNull();
    });
  });
});
