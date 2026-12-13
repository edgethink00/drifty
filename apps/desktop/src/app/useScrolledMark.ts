import { useCallback, useEffect, useState } from "react";

/**
 * Marks a scroll container with `data-scrolled` while its content sits scrolled
 * past the top, so the edge above it can draw a rule only when something has
 * slid underneath. Returns a callback ref, because the sidebar's scroll area is
 * remounted when Settings swaps the sidebar out and back.
 */
export function useScrolledMark<T extends HTMLElement>(): (node: T | null) => void {
  const [node, setNode] = useState<T | null>(null);

  useEffect(() => {
    if (!node) return;
    const update = () => node.toggleAttribute("data-scrolled", node.scrollTop > 1);
    update();
    node.addEventListener("scroll", update, { passive: true });
    return () => {
      node.removeEventListener("scroll", update);
      node.removeAttribute("data-scrolled");
    };
  }, [node]);

  return useCallback((next: T | null) => setNode(next), []);
}
