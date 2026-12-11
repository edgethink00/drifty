import { describe, expect, it } from "vitest";
import { asMe } from "./memorySelf";

describe("the person's own names read as me", () => {
  it("turns a Korean name and its particle into 나", () => {
    expect(asMe("윤하람이 PR을 머지했어요.", ["윤하람"], "나")).toBe("내가 PR을 머지했어요.");
    expect(asMe("[[윤하람]]은 일정을 조정해요.", ["윤하람"], "나")).toBe("나는 일정을 조정해요.");
    expect(asMe("Mira가 윤하람에게 승인을 보냈어요.", ["윤하람"], "나")).toBe("Mira가 나에게 승인을 보냈어요.");
    expect(asMe("윤하람님의 체크리스트", ["윤하람"], "나")).toBe("나의 체크리스트");
  });

  it("leaves quoted words and longer names as they were", () => {
    expect(asMe("Mira가 “윤하람이 맡아요”라고 썼어요.", ["윤하람"], "나")).toBe("Mira가 “윤하람이 맡아요”라고 썼어요.");
    expect(asMe("윤하람팀이 회의를 열었어요.", ["윤하람"], "나")).toBe("윤하람팀이 회의를 열었어요.");
  });

  it("uses I, me and my in English", () => {
    expect(asMe("Haram Yoon moved the release.", ["Haram Yoon"], "Me")).toBe("I moved the release.");
    expect(asMe("Mira thanked Haram Yoon. Haram Yoon's list is done.", ["Haram Yoon"], "Me")).toBe("Mira thanked me. My list is done.");
  });
});
