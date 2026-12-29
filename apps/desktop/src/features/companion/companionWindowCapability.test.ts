import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync("src/features/companion/CompanionWindowApp.tsx", "utf8");
const bridge = readFileSync("src/features/companion/watcherBridge.ts", "utf8");
const capability = JSON.parse(readFileSync("../../src-tauri/capabilities/companion-window.json", "utf8")) as {
  readonly permissions: readonly string[];
};

/** The native commands the Companion window can reach through the bridge functions it imports. */
function companionCommands(): readonly string[] {
  const imported = /import \{([^}]*)\} from "\.\/watcherBridge"/.exec(app)?.[1] ?? "";
  const names = imported.split(",").map((name) => name.replace(/^\s*type\s+/, "").trim()).filter(Boolean);
  const functions = bridge.split(/\n(?=export )/);
  return names.flatMap((name) => {
    const source = functions.find((part) => new RegExp(`^export (async )?function ${name}\\b`).test(part)) ?? "";
    return [...source.matchAll(/invoke(?:<[^(]*>)?\("([a-z_]+)"/g)].map((match) => match[1]);
  });
}

describe("companion window capability", () => {
  // A refused command only logs, so the card closes and the button does nothing.
  it("allows every command the window's buttons send", () => {
    const commands = companionCommands();
    expect(commands).toContain("watcher_peek_respond");
    const refused = commands.filter((command) => !capability.permissions.includes(`allow-${command.replace(/_/g, "-")}`));
    expect(refused).toEqual([]);
  });
});
