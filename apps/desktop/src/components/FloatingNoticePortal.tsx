import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { attachNoticeStack } from "./noticeStackLayout";
import "./FloatingNoticePortal.css";

const hosts = new WeakMap<Document, { element: HTMLDivElement; users: number; detach: () => void }>();

/** One bottom-right lane stacks concurrent app notices as a deck (see noticeStackLayout). */
export function FloatingNoticePortal({ children }: { readonly children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (typeof document === "undefined") return undefined;
    let entry = hosts.get(document);
    if (!entry) {
      const element = document.createElement("div");
      element.className = "floating-notice-stack";
      document.body.appendChild(element);
      entry = { element, users: 0, detach: attachNoticeStack(element) };
      hosts.set(document, entry);
    }
    entry.users += 1;
    setHost(entry.element);
    return () => {
      entry.users -= 1;
      if (entry.users === 0) { entry.detach(); entry.element.remove(); hosts.delete(document); }
    };
  }, []);
  return host ? createPortal(children, host) : null;
}
