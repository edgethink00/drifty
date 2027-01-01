import { describe, expect, it } from "vitest";
import { cliClassificationModel, olderCliClassificationModel } from "./cliClassificationModels";

const setup = (model: string) => ({ anthropicModel: model, openaiModel: model });

describe("CLI classification models", () => {
  it("moves a saved earlier model to the current one of its line", () => {
    expect(cliClassificationModel("claude_cli", setup("claude-sonnet-5-5"))).toBe("claude-sonnet-5-6");
    expect(cliClassificationModel("codex_cli", setup("gpt-6.1-sol"))).toBe("gpt-6.2-sol");
  });
  it("keeps the light defaults for them and for anything the CLI does not offer", () => {
    expect(cliClassificationModel("claude_cli", setup("claude-haiku-5-5"))).toBe("claude-haiku-5-5");
    expect(cliClassificationModel("codex_cli", setup("gpt-6-luna"))).toBe("gpt-6-luna");
    expect(cliClassificationModel("claude_cli", setup("gpt-6.1-sol"))).toBe("claude-haiku-5-5");
    expect(cliClassificationModel("codex_cli", setup("gpt-5-mini"))).toBe("gpt-6-luna");
  });
  it("knows an earlier model only for the ones it replaced", () => {
    expect(olderCliClassificationModel("gpt-6.2-sol")).toBe("gpt-6.1-sol");
    expect(olderCliClassificationModel("gpt-6-luna")).toBeUndefined();
  });
});
