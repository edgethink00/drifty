import { Component, type ErrorInfo, type ReactNode } from "react";

import { useLocalization } from "../features/localization/LocalizationContext";
import { captureSentryException } from "../lib/observability/sentryClient";
import "./screen-error.css";

type ScreenErrorBoundaryProps = {
  /** The screen's fixed name in the error report, never anything a person wrote. */
  readonly screen: string;
  /** What is being shown. Moving to another page, day or section draws the screen again. */
  readonly resetKey: string;
  /** The screen covers the page rendered after it, as Chat does. */
  readonly covers?: boolean;
  /** Leaves a past day whose records may be what fails. */
  readonly onGoToday?: () => void;
  readonly children: ReactNode;
};

type ScreenErrorBoundaryState = {
  readonly failed: boolean;
  readonly retried: boolean;
};

/**
 * Keeps an error inside the screen it came from, so the sidebar and the other
 * screens stay usable. It never retries by itself: the screen is drawn again
 * once per press of Retry or per move to something else.
 */
export class ScreenErrorBoundary extends Component<ScreenErrorBoundaryProps, ScreenErrorBoundaryState> {
  state: ScreenErrorBoundaryState = { failed: false, retried: false };
  private reported: string | null = null;

  static getDerivedStateFromError(): Partial<ScreenErrorBoundaryState> {
    return { failed: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    // Pressing Retry on the same failure is not another error.
    const failure = `${this.props.screen}:${String(error)}`;
    if (this.reported === failure) return;
    this.reported = failure;
    captureSentryException(error, {
      tags: { surface: "app", phase: "react_render", screen: this.props.screen },
      extra: { componentStack: errorInfo.componentStack ?? "" },
    });
  }

  componentDidUpdate(previousProps: ScreenErrorBoundaryProps, previousState: ScreenErrorBoundaryState) {
    if (!previousState.failed) return;
    if (!this.state.failed) {
      // The screen was drawn: a later failure is a new one.
      this.reported = null;
      if (this.state.retried) this.setState({ retried: false });
    } else if (previousProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false, retried: false });
    }
  }

  private readonly retry = () => this.setState({ failed: false, retried: true });

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ScreenError
        covers={this.props.covers}
        retried={this.state.retried}
        onRetry={this.retry}
        onGoToday={this.props.onGoToday}
      />
    );
  }
}

function ScreenError({ covers = false, retried, onRetry, onGoToday }: {
  readonly covers?: boolean;
  readonly retried: boolean;
  readonly onRetry: () => void;
  readonly onGoToday?: () => void;
}) {
  const { t } = useLocalization();
  return (
    <section className={covers ? "page screen-error screen-error--covers" : "page screen-error"} role="alert">
      <div className="screen-error__body">
        <svg className="screen-error__mark" viewBox="0 0 64 52" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <path d="M29 48H8a5 5 0 0 1-5-5V9a5 5 0 0 1 5-5h25l-5 14 8 9-7 21Z" />
          <path d="M41 4h15a5 5 0 0 1 5 5v34a5 5 0 0 1-5 5H37l7-21-8-9 5-14Z" />
          <path d="M3 14h26M40 14h21" />
        </svg>
        <div className="screen-error__copy">
          <h2>{t("screenError.title")}</h2>
          <p>{t(retried ? "screenError.again" : "screenError.body")}</p>
        </div>
        <div className="screen-error__actions">
          <button type="button" className="app-btn app-btn--secondary" onClick={onRetry}>{t("common.retry")}</button>
          {onGoToday ? <button type="button" className="app-btn app-btn--secondary" onClick={onGoToday}>{t("dashboard.today.goToday")}</button> : null}
        </div>
      </div>
    </section>
  );
}
