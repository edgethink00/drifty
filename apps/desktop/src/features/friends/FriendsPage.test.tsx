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

function friend(id: string, name: string, hours: readonly number[]): FriendEntry {
  return { id, displayName: name, avatarUrl: null, days: week(hours), isSelf: false, updatedAt: null };
}

function controller(overrides: Partial<FriendsController> = {}): FriendsController {
  return {
    status: "ready",
    friends: [friend("minji", "Minji", [3, 3, 3, 3]), friend("seoyeon", "Seoyeon", [2, 2, 2]), friend("junho", "Junho", [1])],
    suggestions: [],
    previewSelf: null,
    reload: vi.fn(),
    addByCode: vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "hana", displayName: "Hana" })),
    acceptSuggestion: vi.fn(async () => ({ kind: "done" as const, status: "added" as const, friendId: "ari", displayName: "Ari" })),
    dismissSuggestion: vi.fn(async () => true),
    remove: vi.fn(async () => true),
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
    communityModel: null,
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

  it("ranks the person among friends and compares first with the friend just above", () => {
    renderPage();
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Minji"),
      expect.stringContaining("Ari (you)"),
      expect.stringContaining("Seoyeon"),
      expect.stringContaining("Junho"),
    ]);
    expect(screen.getByRole("heading", { name: "You and Minji" })).toBeTruthy();
    expect(screen.getByText("Minji is 2h ahead")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Seoyeon/, pressed: false }));
    expect(screen.getByRole("heading", { name: "You and Seoyeon" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Seoyeon/, pressed: true })).toBeTruthy();
  });

  it("states that friends see only daily focus totals", () => {
    renderPage();
    expect(screen.getByText("Friends see only each other's daily focus totals. Apps and sites stay private.")).toBeTruthy();
  });

  it("offers the invite in place of the comparison while there are no friends", () => {
    renderPage({ controller: controller({ friends: [] }) });
    expect(screen.getByText("No friends yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add friend" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    expect(screen.getByRole("dialog", { name: "Add friend" })).toBeTruthy();
    expect((screen.getByLabelText("Your link") as HTMLInputElement).value).toBe(INVITE.url);
  });

  it("adds a friend by code and explains a code nobody has", async () => {
    const addByCode = vi.fn()
      .mockResolvedValueOnce({ kind: "done", status: "not_found", friendId: null, displayName: null })
      .mockResolvedValueOnce({ kind: "done", status: "added", friendId: "hana", displayName: "Hana" });
    renderPage({ controller: controller({ addByCode }) });
    fireEvent.click(screen.getByRole("button", { name: "Add friend" }));
    const input = screen.getByLabelText("Friend's code or link");
    fireEvent.change(input, { target: { value: "DRIFTY-NOBODY0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("No one has this code. Check it and try again.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "DRIFTY-3F9A2C7B1D" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(addByCode).toHaveBeenLastCalledWith("DRIFTY-3F9A2C7B1D");
    expect(screen.getByRole("status").textContent).toBe("You and Hana are now friends");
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
    expect(screen.queryByRole("list")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(props.onSignIn).toHaveBeenCalled();
  });
});

