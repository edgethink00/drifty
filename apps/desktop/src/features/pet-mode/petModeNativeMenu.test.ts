import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  openNativeAutomaticCloseMenu,
  openNativePetModeMenu,
  openNativePetTurnOffSuggestionMenu,
} from "./petModeNativeMenu";

const runtime = vi.hoisted(() => ({ isTauri: true }));
const bridge = vi.hoisted(() => ({ getState: vi.fn(), dispatch: vi.fn() }));
vi.mock("./petModeBridge", () => ({
  getNativePetQuickControlsState: bridge.getState,
  triggerNativePetQuickControlsAction: bridge.dispatch,
}));
const nativeWindow = vi.hoisted(() => ({ label: "pet-mode" }));
const nativeMenu = vi.hoisted(() => ({
  close: vi.fn().mockResolvedValue(undefined),
  create: vi.fn(),
  popup: vi.fn().mockResolvedValue(undefined),
}));
const nativeItems = vi.hoisted(() => ({
  create: vi.fn(),
  nextRid: 0,
}));

vi.mock("../companion/watcherBridge", () => ({
  isTauriRuntime: () => runtime.isTauri,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => nativeWindow,
}));

vi.mock("@tauri-apps/api/menu", () => ({
  Menu: {
    new: nativeMenu.create,
  },
  MenuItem: { new: nativeItems.create },
  Submenu: { new: nativeItems.create },
  CheckMenuItem: { new: nativeItems.create },
}));

beforeEach(() => {
  bridge.getState.mockReset().mockResolvedValue({ automaticCloseSavedEnabled: true, automaticCloseOverride: null });
  bridge.dispatch.mockReset().mockResolvedValue(undefined);
  nativeItems.create.mockReset();
  nativeItems.create.mockImplementation(async (options) => ({
    ...options,
    rid: ++nativeItems.nextRid,
    kind: "MenuItem",
    close: vi.fn().mockResolvedValue(undefined),
  }));
  nativeMenu.popup.mockReset().mockResolvedValue(undefined);
  nativeMenu.close.mockReset().mockResolvedValue(undefined);
});

describe("openNativePetModeMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtime.isTauri = true;
    nativeMenu.create.mockResolvedValue({
      close: nativeMenu.close,
      popup: nativeMenu.popup,
    });
  });

  it("groups duration and presence choices into native submenus", async () => {
    const actions = {
      onOpenDashboard: vi.fn(),
      onOpenSettings: vi.fn(),
      onHide: vi.fn(),
      onPresenceModeChange: vi.fn(),
      onTurnOffPet: vi.fn(),
    };

    await expect(openNativePetModeMenu(actions, {
      language: "en",
    })).resolves.toBe(true);

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => ({
      text: item.text ?? item.item,
    }))).toEqual([
      { text: "Open Drifty" },
      { text: "Pet Settings…" },
      { text: "Separator" },
      { text: "Pause Auto-close" },
      { text: "Hide Pet" },
    ]);
    expect(options.items[3].items.map((child: { text: string }) => child.text)).toEqual([
      "15 Minutes", "1 Hour", "Until Midnight", "Until You Resume",
    ]);
    const hide = options.items[4].items;
    expect(hide.map((child: { text?: string; item?: string }) => child.text ?? child.item)).toEqual([
      "15 Minutes", "30 Minutes", "1 Hour", "Separator", "Show Only When Drifting", "Turn Off Pet",
    ]);
    for (const choice of hide.slice(0, 3)) choice.action();
    expect(actions.onHide.mock.calls).toEqual([["hide15Minutes"], ["hide30Minutes"], ["hideOneHour"]]);
    expect(hide[4].checked).toBe(false);
    hide[4].action();
    expect(actions.onPresenceModeChange).toHaveBeenCalledWith("drift_only");
    hide[5].action();
    expect(actions.onTurnOffPet).toHaveBeenCalledOnce();
    options.items[1].action();
    expect(actions.onOpenSettings).toHaveBeenCalledOnce();
  });

  it("shows the selected accessory inside the submenu", async () => {
    const onAccessoryChange = vi.fn();
    const actions = {
      onOpenDashboard: vi.fn(), onOpenSettings: vi.fn(), onHide: vi.fn(),
      onPresenceModeChange: vi.fn(), onTurnOffPet: vi.fn(), onAccessoryChange,
    };
    const available = ["santa-hat", "blue-earmuffs", "bee-wings"] as const;
    await openNativePetModeMenu(actions, { language: "ko", accessory: { shown: "santa-hat", available } });
    let submenu = nativeMenu.create.mock.calls[0][0].items[3];
    expect(submenu.text).toBe("액세서리");
    expect(submenu.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual(["없음", "Separator", "산타 모자", "귀마개", "꿀벌 날개"]);
    expect(submenu.items[2].checked).toBe(true);
    submenu.items[0].action();
    expect(onAccessoryChange).toHaveBeenLastCalledWith(null);
    submenu.items[4].action();
    expect(onAccessoryChange).toHaveBeenLastCalledWith("bee-wings");

    await openNativePetModeMenu(actions, { language: "en", accessory: { shown: null, available } });
    submenu = nativeMenu.create.mock.calls[1][0].items[3];
    expect(submenu.text).toBe("Accessory");
    expect(submenu.items.slice(2).map((item: { text: string }) => item.text)).toEqual(["Santa hat", "Earmuffs", "Bee wings"]);
    expect(submenu.items[0].checked).toBe(true);
    submenu.items[2].action();
    expect(onAccessoryChange).toHaveBeenLastCalledWith("santa-hat");

    // Without anything to wear the menu keeps its usual shape.
    await openNativePetModeMenu(actions, { language: "en", accessory: null });
    expect(nativeMenu.create.mock.calls[2][0].items[2].item).toBe("Separator");
  });

  it("marks Pro items the person cannot use yet and opens their try-on in Settings instead", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); },
    } });
    const onAccessoryChange = vi.fn();
    const actions = {
      onOpenDashboard: vi.fn(), onOpenSettings: vi.fn(), onHide: vi.fn(),
      onPresenceModeChange: vi.fn(), onTurnOffPet: vi.fn(), onAccessoryChange,
    };
    const available = ["santa-hat", "blue-earmuffs", "amber-glasses"] as const;
    await openNativePetModeMenu(actions, { language: "ko", accessory: { shown: null, available, locked: ["blue-earmuffs"] } });
    const calls = nativeMenu.create.mock.calls;
    const submenu = calls[calls.length - 1][0].items[3];
    expect(submenu.items.slice(2).map((item: { text: string }) => item.text)).toEqual(["산타 모자", "귀마개 · Pro", "뿔테 안경"]);
    expect(submenu.items[3].checked).toBeUndefined();
    submenu.items[3].action();
    expect(onAccessoryChange).not.toHaveBeenCalled();
    expect(actions.onOpenSettings).toHaveBeenCalledOnce();
    expect(JSON.parse(stored.get("drifty.pet.accessoryTryOnRequest")!)).toMatchObject({ id: "blue-earmuffs" });
    submenu.items[4].action();
    expect(onAccessoryChange).toHaveBeenLastCalledWith("amber-glasses");
    vi.unstubAllGlobals();
  });

  it("retains action resources until native selection and releases them after dismissal", async () => {
    const actions = {
      onOpenDashboard: vi.fn(), onOpenSettings: vi.fn(), onHide: vi.fn(),
      onPresenceModeChange: vi.fn(), onTurnOffPet: vi.fn(),
    };
    let dismiss!: () => void;
    nativeMenu.popup.mockImplementationOnce(() => new Promise<void>((resolve) => { dismiss = resolve; }));
    const opened = openNativePetModeMenu(actions);
    await vi.waitFor(() => expect(nativeMenu.popup).toHaveBeenCalledOnce());
    const items = nativeMenu.create.mock.calls[0][0].items;
    const resources = items.filter((item: { rid?: number }) => typeof item.rid === "number");
    expect(resources).toHaveLength(4);
    resources.push(...items[3].items, ...items[4].items.filter((item: { rid?: number }) => typeof item.rid === "number"));
    for (const item of resources) expect(item.close).not.toHaveBeenCalled();
    items[3].items[1].action();
    expect(bridge.dispatch).toHaveBeenCalledWith("automaticClosePause60");
    items[1].action();
    expect(actions.onOpenSettings).toHaveBeenCalledOnce();
    dismiss();
    await expect(opened).resolves.toBe(true);
    for (const item of resources) expect(item.close).toHaveBeenCalledOnce();
    expect(nativeMenu.close).toHaveBeenCalledOnce();
  });

  it("releases partial construction and preserves a popup failure despite cleanup failure", async () => {
    const actions = {
      onOpenDashboard: vi.fn(), onOpenSettings: vi.fn(), onHide: vi.fn(),
      onPresenceModeChange: vi.fn(), onTurnOffPet: vi.fn(),
    };
    const partial = { rid: 777, close: vi.fn().mockResolvedValue(undefined) };
    nativeItems.create.mockResolvedValueOnce(partial).mockRejectedValueOnce(new Error("item failed"));
    await expect(openNativePetModeMenu(actions)).rejects.toThrow("item failed");
    expect(partial.close).toHaveBeenCalledOnce();
    expect(nativeMenu.create).not.toHaveBeenCalled();

    nativeMenu.popup.mockRejectedValueOnce(new Error("popup failed"));
    nativeMenu.close.mockRejectedValueOnce(new Error("close failed"));
    await expect(openNativePetModeMenu(actions)).rejects.toThrow("popup failed");
    const resources = nativeMenu.create.mock.calls[0][0].items.filter((item: { rid?: number }) => typeof item.rid === "number");
    for (const item of resources) expect(item.close).toHaveBeenCalledOnce();
  });

  it("re-reads a running pause and restores the saved choice when the deadline passes", async () => {
    const actions = {
      onOpenDashboard: vi.fn(), onOpenSettings: vi.fn(), onHide: vi.fn(),
      onPresenceModeChange: vi.fn(), onTurnOffPet: vi.fn(),
    };
    const deadline = new Date(2026, 10, 20, 15, 42).getTime();
    const now = vi.spyOn(Date, "now").mockReturnValue(deadline - 500);
    bridge.getState.mockResolvedValue({
      automaticCloseSavedEnabled: true,
      automaticCloseOverride: { enabled: false, kind: "15", endsAtMs: deadline },
    });
    try {
      await openNativePetModeMenu(actions, { language: "ko" });
      let submenu = nativeMenu.create.mock.calls[0][0].items[3];
      expect(submenu.text).toBe("자동 닫기 다시 켜기");
      expect(submenu.items).toBeUndefined();
      expect(nativeMenu.create.mock.calls[0][0].items[4]).toMatchObject({ text: "오후 3:42까지 멈춤", enabled: false });
      submenu.action();
      expect(bridge.dispatch).toHaveBeenCalledWith("automaticCloseRestore");
      now.mockReturnValue(deadline);
      await openNativePetModeMenu(actions, { language: "ko" });
      submenu = nativeMenu.create.mock.calls[1][0].items[3];
      expect(submenu.text).toBe("자동 닫기 멈추기");
      expect(submenu.items).toHaveLength(4);
    } finally {
      now.mockRestore();
    }
  });

  it("offers the way back once the pet only appears when drifting", async () => {
    const actions = {
      onOpenDashboard: vi.fn(),
      onOpenSettings: vi.fn(),
      onHide: vi.fn(),
      onPresenceModeChange: vi.fn(),
      onTurnOffPet: vi.fn(),
    };

    await openNativePetModeMenu(actions, { language: "ko", presenceMode: "drift_only" });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    const choice = options.items[4].items[4];
    expect(choice).toMatchObject({ text: "딴짓할 때만 나타나기", checked: true });
    choice.action();
    expect(actions.onPresenceModeChange).toHaveBeenCalledWith("always");
  });

  it("localizes the native menu in Korean", async () => {
    await openNativePetModeMenu({
      onOpenDashboard: vi.fn(),
      onOpenSettings: vi.fn(),
      onHide: vi.fn(),
      onPresenceModeChange: vi.fn(),
      onTurnOffPet: vi.fn(),
    }, { language: "ko" });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "Drifty 열기",
      "펫 설정…",
      "Separator",
      "자동 닫기 멈추기",
      "펫 숨기기",
    ]);
  });

  it("puts the quieter step before a full turn-off in the one-time suggestion", async () => {
    const actions = { onChooseDriftOnly: vi.fn(), onConfirmTurnOff: vi.fn() };

    await expect(openNativePetTurnOffSuggestionMenu(actions, { language: "ko" })).resolves.toBe(true);

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; enabled?: boolean }) => [item.text, item.enabled ?? true])).toEqual([
      ["펫을 완전히 끌까요?", false],
      ["딴짓할 때만 나타나기", true],
      ["완전히 끄기", true],
    ]);
    options.items[1].action();
    expect(actions.onChooseDriftOnly).toHaveBeenCalledOnce();
    options.items[2].action();
    expect(actions.onConfirmTurnOff).toHaveBeenCalledOnce();
  });
});

describe("openNativeAutomaticCloseMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtime.isTauri = true;
    nativeMenu.create.mockResolvedValue({
      close: nativeMenu.close,
      popup: nativeMenu.popup,
    });
  });

  it("starts directly with four pause choices when the saved setting is on", async () => {
    const onAction = vi.fn();

    await openNativeAutomaticCloseMenu(onAction, {
      savedEnabled: true,
      override: null,
      language: "ko",
    });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "15분 멈추기",
      "1시간 멈추기",
      "자정까지 멈추기",
      "다시 켤 때까지 멈추기",
    ]);
    options.items[0].action();
    expect(onAction).toHaveBeenCalledWith("automaticClosePause15");
  });

  it("shows one permanent enable action when the saved setting is off", async () => {
    const onAction = vi.fn();

    await openNativeAutomaticCloseMenu(onAction, {
      savedEnabled: false,
      override: null,
      language: "ko",
    });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "자동 닫기 켜기",
    ]);
    options.items[0].action();
    expect(onAction).toHaveBeenCalledWith("automaticCloseTurnOn");
  });

  it("reduces a timed pause to one explicit resume action", async () => {
    const onAction = vi.fn();

    await openNativeAutomaticCloseMenu(onAction, {
      savedEnabled: true,
      override: { enabled: false, kind: "15", endsAtMs: Date.now() + 15 * 60_000 },
      language: "en",
    });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "Turn Back On Now",
    ]);
    options.items[0].action();
    expect(onAction).toHaveBeenCalledWith("automaticCloseRestore");
  });

  it("reduces a forever pause to one explicit restore action", async () => {
    const onAction = vi.fn();

    await openNativeAutomaticCloseMenu(onAction, {
      savedEnabled: true,
      override: { enabled: false, kind: "forever", endsAtMs: null },
      language: "en",
    });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "Turn Back On Now",
    ]);
    options.items[0].action();
    expect(onAction).toHaveBeenCalledWith("automaticCloseRestore");
  });

  it("reduces a legacy temporary enable to one explicit turn-off action", async () => {
    const onAction = vi.fn();

    await openNativeAutomaticCloseMenu(onAction, {
      savedEnabled: false,
      override: { enabled: true, kind: "15", endsAtMs: Date.now() + 15 * 60_000 },
      language: "en",
    });

    const options = nativeMenu.create.mock.calls[0]?.[0];
    expect(options.items.map((item: { text?: string; item?: string }) => item.text ?? item.item)).toEqual([
      "Turn Back Off Now",
    ]);
    options.items[0].action();
    expect(onAction).toHaveBeenCalledWith("automaticCloseRestore");
  });
});
