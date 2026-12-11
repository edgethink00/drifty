import { describe, expect, it } from "vitest";
import type { MemoryWikiLine, MemoryWikiPage } from "../screen-context/memoryWire";
import { matchingRecords, relatedRecords } from "./memoryRelatedRecords";

function line(id: string, text: string, options: Partial<MemoryWikiLine> = {}): MemoryWikiLine {
  return { id, text, status: "current", app: "com.google.Chrome", firstSeenAt: 10, observedAt: 20,
    originalAvailable: false, originalIds: [], replaces: null, createdAt: null, replacedAt: null, ...options };
}

function page(id: string, title: string, ...lines: MemoryWikiLine[]): MemoryWikiPage {
  return { id, title, kind: "project", updatedAt: 20, lines };
}

describe("memory links to remembered evidence", () => {
  it("groups current exact mentions across pages without treating a longer name or a past line as a hit", () => {
    const a = page("a", "Launch", line("1", "Dara requested a restart."), line("2", "Daralyn read it."),
      line("3", "Dara was waiting before the restart.", { status: "past" }));
    const b = page("b", "Trial", line("4", "Dara가 다시 점검했어요."), line("5", "Dara had a question later.", { firstSeenAt: 70 }));
    expect(matchingRecords([a, b], "  DARA ").map((group) => group.records.map(({ line }) => line.id))).toEqual([["5"], ["1", "4"]]);
    expect(matchingRecords([a, b], "")).toEqual([]);
    expect(matchingRecords([page("c", "검토", line("6", "박해준이 왔어요."), line("7", "박해님께서 검토했어요."))], "박해")
      .flatMap((group) => group.records.map(({ line }) => line.id))).toEqual(["7"]);
  });

  it("offers the exact memories on both sides of a scoped reference", () => {
    const here = line("1", "The restart confirmation in quill/desktop#42 is pending.");
    const there = line("2", "Restart was exercised in https://github.com/quill/desktop/pull/42.");
    const a = page("a", "Restart behavior", here);
    const b = page("b", "Installer verification", there);
    expect(relatedRecords(a, [a, b])).toEqual([
      { page: b, here, there, references: ["quill/desktop#42"] },
    ]);
    expect(relatedRecords(a, [a, page("b", b.title, { ...there, status: "past" })])).toEqual([]);
  });

  it("skips pages sharing versions, symptoms or titles without a shared issue or pull request", () => {
    const a = page("a", "Quill 3.4.2 서명 검토", line("1", "3.4.2의 확인창이 잠금 해제 뒤 다시 나타났어요."));
    const b = page("b", "배포 전 확인", line("2", "3.4.2 공개 전 확인창이 반복되는지 검증이 필요해요."));
    const c = page("c", "Quill 출시 영상", line("3", "3.4.2 검증을 마친 뒤 동영상 자막을 준비해요."));
    const d = page("d", "Quill 3.4.3 서명 검토", line("4", "3.4.3의 확인창이 잠금 해제 뒤 다시 나타났어요."));
    expect(relatedRecords(a, [a, b, c, d])).toEqual([]);
  });

  it("requires both current lines to include the same repository and number", () => {
    const a = page("a", "Restart warning check", line("1", "quill/desktop#42 checked the restart warning banner."));
    const b = page("b", "Restart warning note", line("2", "quill/docs#42 describes the restart warning banner."));
    const c = page("c", "Restart warning · quill/desktop#42", line("3", "See #42 for the restart warning banner."));
    const d = page("d", "Restart warning report", line("4", "See https://github.com/Quill/Desktop/issues/43."));
    expect(relatedRecords(a, [a, b, c, d])).toEqual([]);
  });
});
