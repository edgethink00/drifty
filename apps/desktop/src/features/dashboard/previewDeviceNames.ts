/*
 * Dev-server preview (owner review 2026-12-08): what a computer is called on
 * the calendar. A computer's name is not chosen by its owner: the app builds
 * it from the hardware ("MacBook Air (Apple M2)", "LENOVO 83JC (13th Gen
 * Intel(R) Core(TM) i7-1355U)") and re-sends it on every registration. Among
 * accounts with several computers most are Macs only, and about a third have
 * two computers with the very same name, so the calendar has to tell them
 * apart itself.
 */
import type { PreviewDeviceKind } from "./previewDeviceGlyph";

export type PreviewDeviceRecord = { readonly label: string; readonly platform: "macos" | "windows"; readonly current: boolean };
/** raw: the stored name as is. short: the model in plain words, told apart only where two collide. relative: this computer and the others by number. */
export type PreviewNamingStyle = "raw" | "short" | "relative";

const BRANDS: readonly (readonly [RegExp, string])[] = [
  [/^samsung( electronics)?( co\.,? ltd\.?)?$/i, "Samsung"],
  [/^lenovo$/i, "Lenovo"],
  [/^dell( inc\.?)?$/i, "Dell"],
  [/^(hp|hewlett-packard)$/i, "HP"],
  [/^asus(tek)?( computer)?( inc\.?)?$/i, "ASUS"],
  [/^acer$/i, "Acer"],
  [/^micro-star( international)?( co\.,? ltd\.?)?$/i, "MSI"],
  [/^gigabyte( technology)?( co\.,? ltd\.?)?$/i, "Gigabyte"],
  [/^lg( electronics)?$/i, "LG"],
  [/^microsoft( corporation)?$/i, "Microsoft"],
  [/^huawei$/i, "Huawei"],
];
const BRAND_PREFIX = /^(SAMSUNG ELECTRONICS CO\.,? LTD\.?|Micro-Star International Co\.,? Ltd\.?|ASUSTeK COMPUTER INC\.?|Dell Inc\.?|LG Electronics|Microsoft Corporation|Hewlett-Packard|Gigabyte Technology Co\.,? Ltd\.?|[A-Za-z]+)\s*/;

/** "Apple M5 Max" as "M5 Max", "Intel(R) Core(TM) i7-1355U" as "i7", "Core Ultra 7 155H" as "Ultra 7". */
function shortChip(chip: string | null): string | null {
  if (!chip) return null;
  const apple = chip.match(/Apple (M\d+(?: (?:Pro|Max|Ultra))?)/);
  if (apple) return apple[1]!;
  const ultra = chip.match(/Ultra (\d)/);
  if (ultra) return "Ultra " + ultra[1];
  const intel = chip.match(/\b(i[3579])-\d/);
  if (intel) return intel[1]!;
  const ryzen = chip.match(/Ryzen (?:AI )?(\d)/);
  if (ryzen) return "Ryzen " + ryzen[1];
  const snapdragon = chip.match(/Snapdragon(?:\(R\))? (X\d? (?:Elite|Plus))/);
  return snapdragon ? snapdragon[1]! : null;
}

/** How a name is written: the model as Apple writes it or shortened ("Mac Air"), the chip only where names collide or always. */
export type PreviewNameForm = { readonly model: "official" | "short"; readonly chip: "needed" | "always" };
const DEFAULT_FORM: PreviewNameForm = { model: "official", chip: "needed" };
/** "MacBook Air" as "Mac Air". MacBook Pro as "Mac Pro" would read as Apple's Mac Pro tower. */
function shortModel(name: string): string {
  return name.replace(/^MacBook Air\b/, "Mac Air").replace(/^MacBook Pro\b/, "Mac Pro").replace(/^MacBook Neo\b/, "Mac Neo");
}

function splitLabel(label: string): { readonly model: string; readonly chip: string | null } {
  const match = label.match(/^(.*?)\s*\((.*)\)\s*$/);
  return match ? { model: match[1]!.trim(), chip: match[2]!.trim() } : { model: label.trim(), chip: null };
}

/** The model in words a person says: "MacBook Air", "HP EliteBook", "Lenovo" (a bare model code says nothing). */
export function shortComputerName(device: PreviewDeviceRecord): string {
  const { model } = splitLabel(device.label);
  // Old Windows builds registered as the server's default "Mac".
  if (device.platform === "windows" && (model === "Mac" || model === "" || model === "Windows PC")) return "Windows PC";
  if (device.platform === "macos") return model === "Apple Virtual Machine 1" ? "가상 Mac" : model || "Mac";
  // HP sells its gaming line as "Victus by HP …".
  const victus = model.match(/^Victus by HP\b/i);
  if (victus) return "HP Victus";
  const prefix = model.match(BRAND_PREFIX)?.[1] ?? "";
  const brand = BRANDS.find(([pattern]) => pattern.test(prefix.trim()))?.[1] ?? (prefix.trim() || null);
  const rest = model.slice(prefix.length).trim();
  // Keep product words (EliteBook, Inspiron, Galaxy Book); drop model codes (83JC, 960XHA, 16Z90Q-G.AA5BK).
  const words: string[] = [];
  for (const token of rest.split(/\s+/)) {
    if (/^[A-Z]?[a-z]+(?:[A-Z][a-z]+)*$/.test(token) || /^(XPS|ROG|TUF|OMEN)$/i.test(token)) words.push(token);
    else break;
  }
  // Surface names itself; "Microsoft Surface Laptop" says Microsoft twice.
  if (brand === "Microsoft" && words[0] === "Surface") return words.slice(0, 2).join(" ");
  const name = [brand, ...words.slice(0, 2)].filter(Boolean).join(" ");
  return name || "Windows PC";
}

export function previewComputerGlyph(device: PreviewDeviceRecord): PreviewDeviceKind {
  return device.platform === "macos" && /MacBook/.test(device.label) ? "laptop" : "desktop";
}

/** Each computer's name on the calendar, in the given style. */
export function previewComputerNames(devices: readonly PreviewDeviceRecord[], style: PreviewNamingStyle, form: PreviewNameForm = DEFAULT_FORM): string[] {
  if (style === "raw") return devices.map((device) => device.label);
  if (style === "relative") {
    let other = 0;
    const others = devices.filter((device) => !device.current).length;
    return devices.map((device) => (device.current ? "이 컴퓨터" : others > 1 ? "다른 컴퓨터 " + ++other : "다른 컴퓨터"));
  }
  // The current computer is "이 Mac"/"이 PC": its cards carry no tag, so only the others must be told apart.
  // Another computer of the same model as this one is "다른 MacBook Air".
  const currentModel = devices.find((device) => device.current);
  const currentShort = currentModel ? shortComputerName(currentModel) : null;
  const base = devices.map((device) => {
    if (device.current) return device.platform === "macos" ? "이 Mac" : "이 PC";
    const name = shortComputerName(device);
    return name === currentShort ? "다른 " + name : name;
  });
  const chips = devices.map((device) => shortChip(splitLabel(device.label).chip));
  const written = (name: string) => (form.model === "short" ? name.replace(/^(다른 )?(.*)$/, (_, other: string | undefined, model: string) => (other ?? "") + shortModel(model)) : name);
  const names = base.map((name, index) => {
    const chip = chips[index];
    if (devices[index]!.current) return name;
    if (form.chip === "always") return chip ? written(name) + " (" + chip + ")" : written(name);
    const twins = base.flatMap((other, at) => (other === name && at !== index ? [at] : []));
    // Two computers called the same: the chip tells them apart when it differs.
    return chip && twins.length && twins.every((at) => chips[at] !== chip) ? written(name) + " (" + chip + ")" : written(name);
  });
  // Still the same: number them in the order they were added.
  const seen = new Map<string, number>();
  return names.map((name) => {
    if (names.filter((other) => other === name).length < 2) return name;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return name + " " + n;
  });
}

/** Realistic pairs, shaped like the stored names (owner review 2026-12-08). */
export const PREVIEW_COMPUTER_SCENARIOS = {
  "air-mini": [{ label: "MacBook Air (Apple M2)", platform: "macos", current: true }, { label: "Mac mini (Apple M4)", platform: "macos", current: false }],
  "pro-pro": [{ label: "MacBook Pro (Apple M3 Pro)", platform: "macos", current: true }, { label: "MacBook Pro (Apple M1 Pro)", platform: "macos", current: false }],
  "air-air": [{ label: "MacBook Air (Apple M2)", platform: "macos", current: true }, { label: "MacBook Air (Apple M2)", platform: "macos", current: false }],
  "air-lenovo": [{ label: "MacBook Air (Apple M2)", platform: "macos", current: true }, { label: "LENOVO 83JC (13th Gen Intel(R) Core(TM) i7-1355U)", platform: "windows", current: false }],
  "pro-max": [{ label: "MacBook Pro (Apple M4 Max)", platform: "macos", current: true }, { label: "MacBook Pro (Apple M5 Max)", platform: "macos", current: false }],
  "air-surface": [{ label: "MacBook Air (Apple M5)", platform: "macos", current: true }, { label: "Microsoft Corporation Surface Laptop 7th Edition (Snapdragon(R) X Elite - X1E80100 - Qualcomm(R) Oryon(TM) CPU)", platform: "windows", current: false }],
  "air-samsung": [{ label: "MacBook Air (Apple M3)", platform: "macos", current: true }, { label: "SAMSUNG ELECTRONICS CO., LTD. 960XHA (Intel(R) Core(TM) Ultra 7 155H)", platform: "windows", current: false }],
} as const satisfies Record<string, readonly PreviewDeviceRecord[]>;
export type PreviewComputerScenario = keyof typeof PREVIEW_COMPUTER_SCENARIOS;

const COMPACT_BRANDS = new Set(["Samsung", "Lenovo", "Dell", "HP", "ASUS", "Acer", "MSI", "Gigabyte", "LG", "Microsoft", "Huawei"]);
/** The name for a narrow card: the family word and what tells it apart.
 *  "다른 MacBook Pro" as "다른 Pro", "MacBook Pro (M5 Max)" as "Pro M5 Max", "HP EliteBook" as "EliteBook", "Surface Laptop" as "Surface". */
export function compactComputerName(name: string): string {
  const other = name.startsWith("다른 ") ? "다른 " : "";
  let short = name.slice(other.length).replace(/^(?:MacBook|Mac) (Air|Pro|Neo)\b/, "$1").replace(/^Surface Laptop\b/, "Surface");
  const [first, ...rest] = short.split(" ");
  if (first && COMPACT_BRANDS.has(first) && rest.length && !rest[0]!.startsWith("(")) short = rest.join(" ");
  return other + short.replace(/ \((.*)\)$/, " $1");
}

