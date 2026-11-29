// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalizationTestProvider } from "../localization/LocalizationContext";
import { trackerClient } from "../../lib/api/trackerClient";
import * as recordsExportClient from "../../lib/api/recordsExportClient";
import { ExportRecordsModal } from "./ExportRecordsModal";

const segment = {
  id: "1", startedAt: "2026-11-29T09:00:00", endedAt: "2026-11-29T09:30:00", durationSeconds: 1800,
  appName: "Code Editor", windowTitle: "Plan, draft", classification: { category: "workspace", productivity: "focus" },
};

function renderModal(onClose = vi.fn()) {
  return render(<LocalizationTestProvider language="en"><ExportRecordsModal onClose={onClose} /></LocalizationTestProvider>);
}

describe("ExportRecordsModal", () => {
  afterEach(() => vi.restoreAllMocks());

  it("saves the period as a CSV with every record and says where it went", async () => {
    vi.spyOn(trackerClient, "getTimelinePage").mockResolvedValue({ items: [segment] as never, hasMore: false, nextCursor: null });
    const save = vi.spyOn(recordsExportClient, "saveRecordsExport").mockResolvedValue("/Users/alex/Downloads/drifty-records-x.csv");
    renderModal();
    fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const [fileName, contents] = save.mock.calls[0];
    expect(fileName).toMatch(/^drifty-records-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(contents.startsWith("\uFEFFstarted_at,")).toBe(true);
    expect(contents).toContain('"Plan, draft"');
    expect(contents).toContain(",workspace,Workspace,focus,This device\r\n");
    expect(await screen.findByText("Saved 1 records to Downloads as drifty-records-x.csv.")).toBeTruthy();
  });

  it("switches to JSON and says so when the period has no records", async () => {
    vi.spyOn(trackerClient, "getTimelinePage").mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    const save = vi.spyOn(recordsExportClient, "saveRecordsExport");
    renderModal();
    fireEvent.click(screen.getByRole("button", { name: "JSON · for code" }));
    expect(screen.getByRole("button", { name: "JSON · for code" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Export/ }));
    expect(await screen.findByText("There are no records in this period.")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});

