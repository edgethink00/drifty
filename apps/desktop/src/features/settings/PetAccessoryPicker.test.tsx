// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalizationTestProvider } from "../localization/LocalizationContext";
import {
  PET_ACCESSORY_LOCKED_STORAGE_KEY,
  PET_ACCESSORY_PREVIEW_STORAGE_KEY,
  requestPetAccessoryTryOn,
  resetPetAccessoryChoice,
  usePetAccessory,
} from "../pet-mode/petAccessories";
import { readRevertedLooks, type ProLooksAccess } from "../pro-looks/proLooks";
import { ProLooksProvider, useProLooksController } from "../pro-looks/useProLooksController";
import { PetAccessoryRow } from "./PetAccessoryPicker";

const PRO: ProLooksAccess = { state: "open", trialEndsAt: null, trialing: false };
const FREE: ProLooksAccess = { state: "upgrade" };
const openProSheet = vi.fn();

function Harness({ access }: { readonly access: ProLooksAccess }) {
  const [{ shown, chosen }, setAccessory] = usePetAccessory();
  const looks = useProLooksController({
    access, appIconsSupported: false, coat: "ivory", setCoat: vi.fn(), flowOpen: false,
    requestSignIn: vi.fn(), startTrial: vi.fn(async () => undefined), openProSheet, openAccountSettings: vi.fn(),
    accessory: shown, setAccessory, resetAccessory: resetPetAccessoryChoice, accessoryChosen: chosen,
  });
  return (
    <LocalizationTestProvider language="en">
      <ProLooksProvider value={looks}>
        <PetAccessoryRow isNew={false} coat="ivory" />
        <output data-testid="worn">{shown ?? "none"}</output>
      </ProLooksProvider>
    </LocalizationTestProvider>
  );
}

const chips = () => screen.getAllByRole("radio").map((chip) => chip.getAttribute("aria-label"));
const worn = () => screen.getByTestId("worn").textContent;
const dialog = () => within(screen.getByRole("dialog", { name: "Accessory" }));

beforeEach(() => {
  window.localStorage.clear();
  openProSheet.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 10, 12));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("locks the earmuffs, wings and sunglasses without Pro and keeps the Santa hat, gingerbread and round glasses free", () => {
  render(<Harness access={FREE} />);
  expect(chips()).toEqual(["None", "Santa hat", "Earmuffs · Pro", "Bee wings · Pro", "Sunglasses · Pro"]);
  expect(JSON.parse(window.localStorage.getItem(PET_ACCESSORY_LOCKED_STORAGE_KEY)!)).toEqual(["blue-earmuffs", "bee-wings", "jazz-sunglasses"]);
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  const names = dialog().getAllByRole("radio").map((chip) => chip.getAttribute("aria-label"));
  expect(names).toEqual(["Santa hat", "Gingerbread", "None", "Earmuffs · Pro", "Bee wings · Pro", "Sunglasses · Pro", "Round glasses"]);
  fireEvent.click(dialog().getByRole("radio", { name: "Round glasses" }));
  expect(worn()).toBe("amber-glasses");
});

it("tries a locked item on, unsaved, on the desktop and in the dialog, and puts the saved one back on close", async () => {
  render(<Harness access={FREE} />);
  expect(worn()).toBe("santa-hat");
  fireEvent.click(screen.getByRole("radio", { name: "Earmuffs · Pro" }));
  expect(dialog().getByText("Trying on")).toBeTruthy();
  expect(window.localStorage.getItem(PET_ACCESSORY_PREVIEW_STORAGE_KEY)).toBe("blue-earmuffs");
  expect(worn()).toBe("santa-hat");
  fireEvent.click(dialog().getByRole("button", { name: "Upgrade to Pro" }));
  expect(openProSheet).toHaveBeenCalledWith({ kind: "accessory", id: "blue-earmuffs" });
  expect(worn()).toBe("santa-hat");
});

it("closing the try-on leaves the saved item on", async () => {
  render(<Harness access={FREE} />);
  fireEvent.click(screen.getByRole("radio", { name: "Bee wings · Pro" }));
  fireEvent.click(dialog().getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(window.localStorage.getItem(PET_ACCESSORY_PREVIEW_STORAGE_KEY)).toBeNull();
  expect(worn()).toBe("santa-hat");
});

it("opens every item with Pro", () => {
  render(<Harness access={PRO} />);
  expect(chips()).toEqual(["None", "Santa hat", "Earmuffs", "Bee wings", "Sunglasses"]);
  fireEvent.click(screen.getByRole("radio", { name: "Earmuffs" }));
  expect(worn()).toBe("blue-earmuffs");
  expect(JSON.parse(window.localStorage.getItem(PET_ACCESSORY_LOCKED_STORAGE_KEY)!)).toEqual([]);
});

it("opens the try-on for a locked item picked from the pet's menu", () => {
  requestPetAccessoryTryOn("bee-wings", Date.now());
  render(<Harness access={FREE} />);
  expect(dialog().getByText("Trying on")).toBeTruthy();
  expect(window.localStorage.getItem(PET_ACCESSORY_PREVIEW_STORAGE_KEY)).toBe("bee-wings");
  expect(worn()).toBe("santa-hat");
});

it("takes a Pro item off when Pro ends, says so under the row, and puts it back when Pro starts again", () => {
  const { rerender } = render(<Harness access={PRO} />);
  fireEvent.click(screen.getByRole("radio", { name: "Earmuffs" }));
  expect(worn()).toBe("blue-earmuffs");
  rerender(<Harness access={FREE} />);
  expect(worn()).toBe("santa-hat");
  expect(readRevertedLooks()).toEqual({ accessory: "blue-earmuffs" });
  expect(screen.getByText(/took off ‘Earmuffs’/)).toBeTruthy();
  rerender(<Harness access={PRO} />);
  expect(worn()).toBe("blue-earmuffs");
  expect(readRevertedLooks()).toBeNull();
});

it("keeps a later free pick instead of bringing the Pro item back", () => {
  const { rerender } = render(<Harness access={PRO} />);
  fireEvent.click(screen.getByRole("radio", { name: "Earmuffs" }));
  rerender(<Harness access={FREE} />);
  act(() => { fireEvent.click(screen.getByRole("radio", { name: "None" })); });
  rerender(<Harness access={PRO} />);
  expect(worn()).toBe("none");
  expect(readRevertedLooks()).toBeNull();
});

it("shows no locks while the plan is still loading", () => {
  render(<Harness access={{ state: "unknown" }} />);
  expect(chips()).toEqual(["None", "Santa hat", "Earmuffs", "Bee wings", "Sunglasses"]);
});
