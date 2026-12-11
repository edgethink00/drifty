// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { FriendIdSettings } from "./FriendIdSettings";
import type { FriendsClient } from "../friends/friendsService";

function fakeClient(handle: Record<string, unknown>, setResult: Record<string, unknown> = { status: "ok", handle: "ari.k" }) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "ensure_friend_handle") return { data: [handle], error: null };
    if (name === "set_friend_handle") return { data: [setResult], error: null };
    return { data: true, error: null };
  });
  return { client: { rpc } as unknown as FriendsClient, rpc };
}

function renderSettings(client: FriendsClient) {
  render(
    <LocalizationTestProvider language="en">
      <FriendIdSettings isEnabled isSignedIn previewScenario={null} client={client} />
    </LocalizationTestProvider>,
  );
}

describe("FriendIdSettings", () => {
  afterEach(cleanup);

  it("shows the ID in a field that copies until it is edited, then saves on Enter", async () => {
    const { client, rpc } = fakeClient({ handle: "ari.shin_1", accepts_requests: true });
    renderSettings(client);
    const field = await screen.findByLabelText("ID");
    expect((field as HTMLInputElement).value).toBe("ari.shin_1");
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.change(field, { target: { value: "Ari.K" } });
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("set_friend_handle", { new_handle: "ari.k" });
    expect((field as HTMLInputElement).value).toBe("ari.k");
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  it("says why an ID cannot be used, and Escape puts the saved one back", async () => {
    const { client } = fakeClient({ handle: "ari", accepts_requests: true }, { status: "taken", handle: null });
    renderSettings(client);
    const field = await screen.findByLabelText("ID");
    fireEvent.change(field, { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.change(field, { target: { value: "minji" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/@minji/u)).toBeTruthy();
    fireEvent.keyDown(field, { key: "Escape" });
    expect((field as HTMLInputElement).value).toBe("ari");
  });

  it("turns requests by ID or email off", async () => {
    const { client, rpc } = fakeClient({ handle: "ari", accepts_requests: true });
    renderSettings(client);
    fireEvent.click(await screen.findByRole("switch", { name: "Let people send friend requests to my ID or email" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_friend_requests_allowed", { allowed: false }));
  });

  it("says when the ID can change again after three changes in 30 days", async () => {
    const { client } = fakeClient({ handle: "ari", accepts_requests: true }, { status: "limited", handle: null, available_at: "2027-01-09T12:00:00Z" });
    renderSettings(client);
    const field = await screen.findByLabelText("ID");
    fireEvent.change(field, { target: { value: "ari.k" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.replace(/\u00A0/gu, " ")).toBe("You can change your ID 3 times in 30 days. You can change it again on January 9.");
  });
});
