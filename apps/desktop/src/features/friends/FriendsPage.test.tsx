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
    friends: [friend("minji", "Minji", [3, 3, 3, 3]), friend("seoyeon", "Seoyeon", [2, 2, 2]), friend("junho", "Junho", [1])],
    suggestions: [],
    requests: [],
    news: [],
    previewSelf: null,
    reload: vi.fn(),
    addByCode: vi.fn(async () => ({ kind: "done" as const, status: "requested" as const, friendId: "hana", displayName: "Hana" })),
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

  it("offers the invite in the list and in place of the comparison while there are no friends", () => {
    renderPage({ controller: controller({ friends: [] }) });
    expect(screen.getByText("No friends yet")).toBeTruthy();
    expect(boardRows()).toEqual([expect.stringContaining("Ari (you)"), expect.stringContaining("Invite a friend")]);
    fireEvent.click(screen.getByRole("button", { name: /Invite a friend/ }));
    expect(screen.getByRole("dialog", { name: "Add friend" })).toBeTruthy();
    expect((screen.getByLabelText("Your link") as HTMLInputElement).value).toBe(INVITE.url);
  });

  it("sends a request by code and explains a code nobody has", async () => {
    const addByCode = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "not_found", friendId: null, displayName: null })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r1", displayName: "Hana" });
    renderPage({ controller: controller({ addByCode }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const input = screen.getByLabelText("Friend's code or link");
    fireEvent.change(input, { target: { value: "DRIFTY-NOBODY0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("No one has this code. Check it and try again.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "DRIFTY-3F9A2C7B1D" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(addByCode).toHaveBeenLastCalledWith("DRIFTY-3F9A2C7B1D");
    expect(screen.getByRole("status").textContent).toBe("Request sent to Hana. They join your list once they accept.");
  });

  it("answers an incoming request and lists an outgoing one until it is accepted or cancelled", async () => {
    const respondRequest = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" }));
    const cancelRequest = vi.fn(async () => true);
    renderPage({
      controller: controller({
        requests: [
          { id: "in1", direction: "incoming", displayName: "Hana", avatarUrl: null, createdAt: null },
          { id: "out1", direction: "outgoing", displayName: "Doyun", avatarUrl: null, createdAt: null },
        ],
        respondRequest,
        cancelRequest,
      }),
    });
    expect(screen.getByText("Hana sent you a friend request")).toBeTruthy();
    expect(boardRows()).toContainEqual(expect.stringContaining("Request sent · waiting for them to accept"));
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
});
