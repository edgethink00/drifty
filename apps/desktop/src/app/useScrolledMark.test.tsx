// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useScrolledMark } from "./useScrolledMark";

function Harness() {
  const ref = useScrolledMark<HTMLDivElement>();
  return <div data-testid="scroll" ref={ref}><div>nav</div></div>;
}

describe("useScrolledMark", () => {
  it("marks the container only while it is scrolled past the top", () => {
    const { getByTestId } = render(<Harness />);
    const node = getByTestId("scroll");
    expect(node.hasAttribute("data-scrolled")).toBe(false);

    node.scrollTop = 24;
    fireEvent.scroll(node);
    expect(node.hasAttribute("data-scrolled")).toBe(true);

    node.scrollTop = 0;
    fireEvent.scroll(node);
    expect(node.hasAttribute("data-scrolled")).toBe(false);
  });
});
