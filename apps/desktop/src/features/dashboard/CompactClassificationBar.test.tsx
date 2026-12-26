// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompactClassificationBar } from "./CompactClassificationBar";
import { LocalizationTestProvider, type DisplayLanguage } from "../localization/LocalizationContext";

function legendRows(minutes: readonly number[], language: DisplayLanguage = "en") {
  const totalSeconds = minutes.reduce((sum, value) => sum + value * 60, 0);
  const entries = minutes.map((value, index) => ({ name: `Group ${index + 1}`, totalSeconds: value * 60, ratio: totalSeconds > 0 ? (value * 60) / totalSeconds : 0 }));
  const { container } = render(
    <LocalizationTestProvider language={language}>
      <CompactClassificationBar title="Categories" ariaLabel="Categories" entries={entries} totalSeconds={totalSeconds}
        getKey={(entry) => entry.name} getLabel={(entry) => entry.name} getColor={() => "green"} getDotClassName={() => ""}
        getAppBreakdown={() => []} appIcons={{}} visibleLimit={5} />
    </LocalizationTestProvider>,
  );
  return [...container.querySelectorAll(".flow-compact-split-chart__legend-item")].map((row) => [...row.children].slice(1).map((cell) => cell.textContent).join(" "));
}

describe("CompactClassificationBar legend", () => {
  it("adds up what the list leaves out in one last row", () => {
    const rows = legendRows([60, 50, 40, 30, 20, 10, 5]);
    expect(rows).toHaveLength(6);
    expect(rows[5]).toBe("2 others 15m");
    expect(legendRows([60, 50, 40, 30, 20, 10, 5], "ko")[5]).toBe("그 외 2개 15분");
  });

  it("names a single entry past the limit instead of counting it", () => {
    expect(legendRows([60, 50, 40, 30, 20, 10])[5]).toBe("Group 6 10m");
  });

  it("adds no row when everything fits or nothing is left to add", () => {
    expect(legendRows([60, 50, 40, 30, 20])).toHaveLength(5);
    expect(legendRows([60, 50, 0, 0, 0, 0, 0])).toHaveLength(2);
    expect(legendRows([0, 0, 0, 0, 0, 0, 0])).toHaveLength(5);
  });
});
