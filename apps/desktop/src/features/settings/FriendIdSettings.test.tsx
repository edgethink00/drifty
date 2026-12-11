// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { FriendIdSettings } from "./FriendIdSettings";
import type { FriendsClient } from "../friends/friendsService";

function fakeClient(handle: Record<string, unknown>) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "ensure_friend_handle") return { data: [handle], error: null };
    if (name === "set_friend_handle") return { data: [{ status: "ok", handle: "ari.k" }], error: null };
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

  it("says an automatic ID came from the sign-in email until it is changed", async () => {
    const { client, rpc } = fakeClient({ handle: "ari.shin_1", accepts_requests: true, automatic: true });
    renderSettings(client);
    expect(await screen.findByText("@ari.shin_1")).toBeTruthy();
    expect(screen.getByText("Made from your sign-in email before the @. Friends see it, so change it if you like.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByLabelText("New ID"), { target: { value: "Ari.K" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Your ID is now @ari.k.")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("set_friend_handle", { new_handle: "ari.k" });
    expect(screen.queryByText("Made from your sign-in email before the @. Friends see it, so change it if you like.")).toBeNull();
  });

  it("turns requests by ID or email off", async () => {
    const { client, rpc } = fakeClient({ handle: "ari", accepts_requests: true, automatic: false });
    renderSettings(client);
    fireEvent.click(await screen.findByRole("switch", { name: "Let people send friend requests to my ID or email" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_friend_requests_allowed", { allowed: false }));
  });
});
