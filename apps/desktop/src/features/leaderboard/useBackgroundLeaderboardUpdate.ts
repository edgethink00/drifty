import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Updates the leaderboard after classification without making classification
 * wait. Both steps read the sign-in, and offline an expired sign-in can take
 * minutes to answer. One update runs at a time; requests that arrive meanwhile
 * share one follow-up, so a slow connection cannot pile them up.
 *
 * The returned function changes with `update`. Automatic classification runs
 * again at once when it does, for example when the account becomes ready;
 * a fixed function would leave that run to the two-minute timer.
 */
export function useBackgroundLeaderboardUpdate(update: () => Promise<void>): () => void {
  const updateRef = useRef(update);
  const runningRef = useRef(false);
  const requestedRef = useRef(false);

  useLayoutEffect(() => {
    updateRef.current = update;
  }, [update]);

  return useCallback(() => {
    requestedRef.current = true;
    if (runningRef.current) return;
    runningRef.current = true;
    void (async () => {
      try {
        while (requestedRef.current) {
          requestedRef.current = false;
          // Each step reports its own failure; the next classification asks again.
          await updateRef.current().catch(() => undefined);
        }
      } finally {
        runningRef.current = false;
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the new identity is the signal described above
  }, [update]);
}
