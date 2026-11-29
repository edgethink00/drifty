// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DataFolderRow, dataFolderLabel } from "./DataFolderRow";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import type { ReactElement } from "react";

const renderWithLocalization = (ui: ReactElement) => render(<LocalizationTestProvider language="en">{ui}</LocalizationTestProvider>);

vi.mock("../../lib/api/shareCardClient", () => ({ isTauriRuntime: () => true }));

describe("dataFolderLabel", () => {
  it("shows the folder that holds the database, with the home folder as ~", () => {
    expect(dataFolderLabel("/Users/alex/Library/Application Support/so.drifty.mac/tracker.sqlite3"))
      .toBe("~/Library/Application Support/so.drifty.mac");
    expect(dataFolderLabel("C:\\Users\\alex\\AppData\\Local\\so.drifty.windows\\tracker.sqlite3"))
      .toBe("C:\\Users\\alex\\AppData\\Local\\so.drifty.windows");
  });
});

describe("DataFolderRow", () => {
  it("shows where the records live and reveals the database in the file manager", async () => {
    const revealPath = vi.fn().mockResolvedValue(undefined);
    const path = "/Users/alex/Library/Application Support/so.drifty.mac/tracker.sqlite3";
    renderWithLocalization(<DataFolderRow loadDatabasePath={() => Promise.resolve(path)} revealPath={revealPath} />);
    expect(await screen.findByText("~/Library/Application Support/so.drifty.mac")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    await waitFor(() => expect(revealPath).toHaveBeenCalledWith(path));
  });

  it("waits for the tracker before offering the folder", async () => {
    renderWithLocalization(<DataFolderRow loadDatabasePath={() => Promise.resolve(null)} revealPath={vi.fn()} />);
    expect(await screen.findByText("Shown once Drifty starts recording.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Show in Finder" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

