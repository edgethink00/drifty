import { describe, expect, it } from "vitest";

import contract from "./chatCliArgsContract.json";
import { parseCodexFeatures, planChatCliTurn, type ChatToolServerSpec } from "./chatCliArgs";
import type { ChatProvider } from "./chatTypes";

const input = contract.input;
const server: ChatToolServerSpec = {
  program: input.toolProgram,
  leadingArgs: input.toolLeadingArgs,
  database: input.database,
  detail: input.detail === "titles" ? "titles" : "safe",
};

function plan(provider: ChatProvider, help?: string) {
  return planChatCliTurn(provider, server, input.workingDirectory, input.requestId, input.instructions, input.prompt,
    parseCodexFeatures(input.codexFeaturesList.join("\n")), {}, false, help);
}

// The native app plans the same turns in src-tauri chat_cli.rs against this contract.
describe("Chat CLI turn plan", () => {
  it("matches the shared contract", () => {
    const codex = plan("codex");
    expect(codex.args).toEqual(contract.codex);
    expect(codex.files).toEqual([]);
    expect(codex.stdin).toBe(contract.stdin.codex);
    const claude = plan("claude");
    expect(claude.args).toEqual(contract.claude);
    expect(claude.files).toEqual(contract.files.claude);
    expect(claude.stdin).toBe(contract.stdin.claude);
  });

  it("hands the app's Chat help to the tool server as a file named after the request", () => {
    const help = contract.help;
    const codex = plan("codex", help.content);
    expect(codex.files).toEqual([help.file]);
    expect(codex.args).toContain("mcp_servers.drifty.args=[" + help.serverArgs.map((arg) => JSON.stringify(arg)).join(",") + "]");
    const claude = plan("claude", help.content);
    expect(claude.files[claude.files.length - 1]).toEqual(help.file);
    expect(JSON.parse(claude.files[1].content).mcpServers.drifty.args).toEqual(help.serverArgs);
    expect(claude.args[claude.args.indexOf("--allowedTools") + 1]).toBe(help.claudeAllowedTools);
  });

  it("leaves the help out of a turn without tools", () => {
    const turn = planChatCliTurn("claude", server, input.workingDirectory, input.requestId, input.instructions, input.prompt, [], {}, true, contract.help.content);
    expect(turn.files.map((file) => file.path)).not.toContain(contract.help.file.path);
    expect(turn.args[turn.args.indexOf("--allowedTools") + 1]).toBe("");
  });
});
