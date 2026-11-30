import { useEffect, useRef, useState, type AnimationEvent } from "react";
import { NoticeAction, NoticeCard, type NoticeCardPhase } from "../../components/NoticeCard";
import { useFloatingNotice } from "../../components/useFloatingNotice";
import { useLocalization } from "../localization/LocalizationContext";
import type { AiConnectionIssueKind } from "./aiConnectionHealth";
import { aiFailureGuidanceKeys } from "./aiFailureGuidance";

/** A failure notice folds to its head after this long unread, so it stops covering the page. */
export const AI_NOTICE_AUTO_FOLD_MS = 8_000;
const AI_NOTICE_FOLD_RETRY_MS = 3_000;

type AiConnectionNoticeProps = {
  /** The failure to speak for (aiConnectionNoticeIssue), or null. */
  readonly issue: AiConnectionIssueKind | null;
  /** Settings > AI connection is open: the place that fixes it already says it. */
  readonly hidden: boolean;
  readonly onOpenSettings: () => void;
};

/**
 * The macOS AI failure notice in the bottom-right stack. It cannot be dismissed,
 * only folded to its head, and leaves when the failure resolves; then a short
 * notice says classification resumed. Left alone, it folds itself after a few
 * seconds; once the person folds or opens it, it stays as they left it.
 */
export function AiConnectionNotice({ issue, hidden, onOpenSettings }: AiConnectionNoticeProps) {
  const { t } = useLocalization();
  const wanted = hidden ? null : issue;
  const [shown, setShown] = useState<AiConnectionIssueKind | null>(wanted);
  const [phase, setPhase] = useState<NoticeCardPhase>("entering");
  const [folded, setFolded] = useState(false);
  const [resumedKey, setResumedKey] = useState<number | null>(null);
  const announced = useRef(wanted !== null);
  const toggledByPerson = useRef(false);
  const previousIssue = useRef(issue);

  useEffect(() => {
    if (wanted !== null) {
      if (wanted !== shown) {
        if (shown !== null && wanted !== shown) { setFolded(false); toggledByPerson.current = false; }
        setShown(wanted);
        setPhase("entering");
      } else if (phase === "leaving") {
        setPhase("entering");
      }
      announced.current = true;
      return undefined;
    }
    if (shown === null || phase === "leaving") return undefined;
    if (prefersReducedMotion()) { setShown(null); return undefined; }
    setPhase("leaving");
    return undefined;
  }, [phase, shown, wanted]);

  // The leave animation normally ends it; this covers a missed animationend.
  useEffect(() => {
    if (phase !== "leaving") return undefined;
    const timer = window.setTimeout(() => setShown(null), 320);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    const before = previousIssue.current;
    previousIssue.current = issue;
    if (before === null || issue !== null) return;
    if (announced.current && !hidden) setResumedKey(Date.now());
    announced.current = false;
    toggledByPerson.current = false;
    setFolded(false);
  }, [hidden, issue]);

  // Fold once it has been read, unless the pointer or focus is still on it.
  useEffect(() => {
    if (shown === null || folded || phase === "leaving" || toggledByPerson.current) return undefined;
    let timer = 0;
    const tryFold = () => {
      const element = document.querySelector<HTMLElement>(".ai-connection-notice");
      const busy = element !== null && (element.matches(":hover") || element.contains(document.activeElement) || element.parentElement?.classList.contains("is-open") === true);
      if (busy) { timer = window.setTimeout(tryFold, AI_NOTICE_FOLD_RETRY_MS); return; }
      setFolded(true);
    };
    timer = window.setTimeout(tryFold, AI_NOTICE_AUTO_FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [folded, phase, shown]);

  const onAnimationEnd = (event: AnimationEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.animationName === "floating-notice-enter" || event.animationName === "notice-stack-arrive") setPhase((current) => current === "entering" ? "settled" : current);
    if (event.animationName === "floating-notice-leave" && wanted === null) setShown(null);
  };

  const failure = shown === null ? null : (
    <NoticeCard
      tone="warn"
      icon="warn"
      role="alert"
      persistentRank={30}
      title={t(shown === "network" ? "ai.notice.pausedTitle" : "ai.notice.stoppedTitle")}
      detail={aiFailureGuidanceKeys(shown).map((key) => t(key)).join(" ")}
      className="ai-connection-notice"
      phase={phase}
      onAnimationEnd={onAnimationEnd}
      fold={{
        folded,
        onToggle: () => { toggledByPerson.current = true; setFolded((value) => !value); },
        expandLabel: t("notice.expand"),
        collapseLabel: t("notice.collapse"),
      }}
    >
      <NoticeAction onClick={onOpenSettings}>
        {t(shown === "authentication" ? "ai.notice.updateKey" : "ai.notice.reviewConnection")}
      </NoticeAction>
    </NoticeCard>
  );
  return (
    <>
      {failure}
      {resumedKey !== null ? <AiConnectionResumedNotice key={resumedKey} onDismiss={() => setResumedKey(null)} /> : null}
    </>
  );
}

function AiConnectionResumedNotice({ onDismiss }: { readonly onDismiss: () => void }) {
  const { t } = useLocalization();
  const notice = useFloatingNotice(onDismiss);
  return (
    <NoticeCard
      tone="ok"
      icon="check"
      title={t("ai.notice.resumedTitle")}
      detail={t("ai.notice.resumedDetail")}
      floating={notice}
      timerLabel={t("settings.deleteHistory.noticeTimer")}
    />
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}
