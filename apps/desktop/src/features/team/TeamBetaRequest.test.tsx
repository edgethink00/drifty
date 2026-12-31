// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamBetaRequest } from "./TeamBetaRequest";

function Page({ email = "mina@studio.example", keep }: { readonly email?: string | null; readonly keep: (email: string) => boolean }) {
  const [requested, setRequested] = useState<string | null>(null);
  return (
    <TeamBetaRequest accountEmail={email} requestedEmail={requested} startOfDayMinutes={0} onRequest={async (address) => {
      const kept = keep(address);
      if (kept) setRequested(address);
      return kept;
    }} />
  );
}

describe("TeamBetaRequest", () => {
  afterEach(cleanup);

  it("asks only for an email, filled from the account, then says the request is in", async () => {
    const keep = vi.fn(() => true);
    render(<Page keep={keep} />);
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("mina@studio.example");

    fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    expect(await screen.findByText("You’re on the waitlist")).toBeTruthy();
    expect(keep).toHaveBeenCalledWith("mina@studio.example");
    expect(screen.queryByRole("button", { name: "Join waitlist" })).toBeNull();
  });

  it("fills an account that signs in while the page is open, but never over typed words", () => {
    const { rerender } = render(<Page email={null} keep={() => true} />);
    const input = screen.getByLabelText("Email") as HTMLInputElement;
    rerender(<Page email="mina@studio.example" keep={() => true} />);
    expect(input.value).toBe("mina@studio.example");
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
  });

  it("keeps the form and says so when the address is wrong or the request fails", async () => {
    render(<Page email={null} keep={() => false} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "mina" } });
    fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    expect(screen.getByRole("alert").textContent).toBe("Enter a valid email address.");

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "mina@studio.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Couldn’t send your request. Try again."));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("mina@studio.example");
  });

  it("keeps the sample team behind the form out of reach", () => {
    const { container } = render(<Page keep={() => true} />);
    const behind = container.querySelector(".team-request__behind");
    expect(behind?.hasAttribute("inert")).toBe(true);
    expect(behind?.getAttribute("aria-hidden")).toBe("true");
    expect(behind?.querySelectorAll(".team-tile").length).toBeGreaterThan(0);
  });
});
