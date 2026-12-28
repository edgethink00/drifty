// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { TeamConfirmedCreate } from "./TeamConfirmedCreate";

afterEach(cleanup);

it("makes a team in two steps, once, with who sees its time", async () => {
  const onCreate = vi.fn(async () => true);
  function Host() {
    const [name, setName] = useState("");
    return <TeamConfirmedCreate name={name} onNameChange={setName} busy={false} error={null} onCancel={() => undefined} onCreate={onCreate} onCreated={() => undefined} onDone={() => undefined} />;
  }
  render(<Host />);
  expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Studio " } });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Nothing is sent until each person presses Send")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: /Team totals only/ }));
  fireEvent.click(screen.getByRole("button", { name: "Create team" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith({ organizationName: "Studio", reach: "team", memberSummary: true }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Create team" })).toBeNull());
});
