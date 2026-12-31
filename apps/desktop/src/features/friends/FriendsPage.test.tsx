// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import type { FriendsInviteLink, FriendsPageProps } from "./FriendsPage";
import { FriendsPage } from "./FriendsPage";
import type { FriendEntry } from "./friendsModel";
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

function controller(overrides: Partial<FriendsController> = {}): FriendsController {
  return {
    status: "ready",
    addFlow: "a",
    friends: [friend("minji", "Minji", [3, 3, 3, 3]), friend("seoyeon", "Seoyeon", [2, 2, 2]), friend("junho", "Junho", [1])],
    suggestions: [],
    requests: [],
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
    setHidesMyFocus: vi.fn(async () => true),
    cheers: new Map(),
    cheer: vi.fn(async () => true),
    ...overrides,
  };
}

const INVITE: FriendsInviteLink = { url: "https://drifty.so/gift/#pass=DRIFTY-3F9A2C7B1D", durationDays: 30, state: "ready", onCreate: null };

function renderPage(props: Partial<FriendsPageProps> = {}) {
  const pageProps: FriendsPageProps = {
    controller: controller(),
    self: { displayName: "Ari", avatarUrl: null, days: week([2, 2, 2, 2, 2]) },
    windowEndDay: END,
    invite: INVITE,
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

describe("FriendsPage", () => {
  afterEach(cleanup);

  it("sends a request by ID or email and names what was typed, not who it reached", async () => {
    const addFriend = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "not_found", friendId: null, displayName: null, target: { kind: "handle", handle: "nobody" } })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r1", displayName: null, target: { kind: "handle", handle: "hana" } })
      .mockResolvedValueOnce({ kind: "done", status: "requested", friendId: "r2", displayName: null, target: { kind: "email", email: "jun@example.com" } });
    renderPage({ controller: controller({ addFriend }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const dialog = screen.getByRole("dialog", { name: "Add friend" });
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

  it("shows the person's own ID in the add dialog to copy and hand to a friend", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const dialog = screen.getByRole("dialog", { name: "Add friend" });
    expect(within(dialog).getByText("@ari")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy your ID" }));
    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy your ID" }));
    expect(await within(dialog).findByText("Copied")).toBeTruthy();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(writeText).toHaveBeenLastCalledWith("@ari");
    vi.unstubAllGlobals();
  });

  it("leaves the ID out of the add dialog while it takes no requests or has not loaded", () => {
    for (const me of [{ handle: "ari", acceptsRequests: false }, null]) {
      renderPage({ controller: controller({ me }) });
      fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
      expect(within(screen.getByRole("dialog", { name: "Add friend" })).queryByText("Your ID")).toBeNull();
      cleanup();
    }
  });

  it("checks the typed ID or email before sending", async () => {
    const addFriend = vi.fn(async () => ({ kind: "invalid" as const }));
    renderPage({ controller: controller({ addFriend }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    fireEvent.change(screen.getByLabelText("Friend's ID or email"), { target: { value: "a@b" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText(/Enter an ID \(3–20 lowercase letters/u)).toBeTruthy();
  });

  it("hides my focus from one friend from the row menu", async () => {
    const setHidesMyFocus = vi.fn(async () => true);
    renderPage({ controller: controller({ setHidesMyFocus }) });
    fireEvent.click(screen.getByRole("button", { name: "More for Minji" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide my focus from Minji" }));
    await waitFor(() => expect(setHidesMyFocus).toHaveBeenCalledWith("minji", true));
    expect(await screen.findByText("Minji no longer sees your focus.")).toBeTruthy();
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

  it("lets someone who came through an invite become friends", async () => {
    const acceptSuggestion = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "ari", displayName: "Ari" }));
    renderPage({ controller: controller({ friends: [], suggestions: [{ id: "s1", displayName: "Ari", avatarUrl: null, createdAt: null }], acceptSuggestion }) });
    expect(screen.getByText("You joined through Ari's invite")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Become friends" }));
    await waitFor(() => expect(acceptSuggestion).toHaveBeenCalledWith("s1"));
  });

  it("asks a signed-out person to sign in and shows no board", () => {
    const props = renderPage({ controller: controller({ status: "signed-out", friends: [] }) });
    expect(document.querySelector(".frl")).toBeNull();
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
      expect(await screen.findByRole("status", { name: "You and Ari are now friends" })).toBeTruthy();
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
  });

  describe("the list", () => {
    const people = () => [...document.querySelectorAll(".frl-person")].map((row) => row.textContent);
    const minji = friend("minji", "Minji", [3, 3, 3, 3, 0, 0, 0.5]);

    it("one row and one figure a person, for the chosen period only", () => {
      renderPage({ controller: controller({ friends: [minji] }) });
      expect(people()).toEqual([expect.stringMatching(/Minji.*12h 30m/u), expect.stringMatching(/You.*10h/u)]);
      fireEvent.click(screen.getByRole("button", { name: "Today" }));
      expect(people()).toEqual([expect.stringMatching(/Minji.*30m/u), expect.stringMatching(/You.*0m/u)]);
    });

    it("answers an incoming request in the list; sent ones wait in the add dialog", async () => {
      const respondRequest = vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" }));
      const cancelRequest = vi.fn(async () => true);
      renderPage({
        controller: controller({
          respondRequest,
          cancelRequest,
          requests: [
            { id: "in1", direction: "incoming", displayName: "Hana", handle: "hana", avatarUrl: null, createdAt: null },
            { id: "out1", direction: "outgoing", displayName: "@doyun", handle: "doyun", avatarUrl: null, createdAt: null, source: "handle" },
          ],
        }),
      });
      expect(screen.getByText("Accept to see each other's daily focus totals. Apps and sites stay private.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Cancel the request to @doyun" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
      await waitFor(() => expect(respondRequest).toHaveBeenCalledWith("in1", true));
      const notice = await screen.findByRole("status", { name: "You and Hana are now friends" });
      expect(within(notice).getByText("Hana")).toBeTruthy();
      expect(within(notice).getByText("You're now friends")).toBeTruthy();
      expect(notice.querySelector(".fr-added__face .fr-avatar")?.textContent).toBe("H");
      fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
      fireEvent.click(within(screen.getByRole("dialog", { name: "Add friend" })).getByRole("button", { name: "Cancel the request to @doyun" }));
      await waitFor(() => expect(cancelRequest).toHaveBeenCalledWith("out1"));
    });

    it("shows the streak, emoji and a figure on friends, and no streak or button on oneself", async () => {
      const cheer = vi.fn(async () => true);
      renderPage({
        controller: controller({
          cheer,
          friends: [friend("minji", "Minji", [3, 3, 3, 3], { streakDays: 12 }), friend("junho", "Junho", [1])],
          cheers: new Map([
            ["minji", { myReaction: null, day: [], week: [{ reaction: "fire", count: 2 }] }],
            ["self", { myReaction: null, day: [], week: [{ reaction: "clap", count: 3 }] }],
          ]),
        }),
      });
      expect(people()).toEqual([expect.stringMatching(/Minji.*12.*2.*12h/u), expect.stringMatching(/You.*3.*10h/u), expect.stringMatching(/Junho.*1h/u)]);
      expect(document.querySelectorAll(".frl-mark")).toHaveLength(1);
      expect(screen.getByTitle("12 days in a row with Minji")).toBeTruthy();
      expect(document.querySelectorAll(".fr-react")).toHaveLength(2);
      fireEvent.click(screen.getByRole("button", { name: "Send On fire" }));
      expect(cheer).toHaveBeenLastCalledWith("minji", "fire");
      fireEvent.click(screen.getByRole("button", { name: "Send Clap" }));
      expect(cheer).toHaveBeenLastCalledWith("junho", "clap");
      cheer.mockResolvedValueOnce(false);
      fireEvent.click(screen.getByRole("button", { name: "Send Clap" }));
      expect(await screen.findByText("Couldn't send that to Junho. Try again.")).toBeTruthy();
    });

    it("marks a friend the person hides from and a total that has gone stale", () => {
      renderPage({ controller: controller({ friends: [friend("minji", "Minji", [3], { hidesMyFocus: true, updatedAt: "2020-01-02T09:00:00Z" })] }) });
      expect(screen.getByText("Your focus is hidden")).toBeTruthy();
      expect(screen.getByText("Updated Jan 2")).toBeTruthy();
      expect(document.querySelector(".frl-time.is-stale")).toBeTruthy();
    });

    it("no friends leaves you, the invite link and adding by ID or email", () => {
      renderPage({ controller: controller({ friends: [] }) });
      expect(people()).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: /^Invite a friend/u }));
      const invite = screen.getByRole("dialog", { name: "Invite a friend" });
      expect((within(invite).getByLabelText("Invite link") as HTMLInputElement).value).toBe(INVITE.url);
      fireEvent.click(within(invite).getByRole("button", { name: "Add by ID or email" }));
      expect(screen.getByRole("dialog", { name: "Add friend" })).toBeTruthy();
    });
  });
});
