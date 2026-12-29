import { useEffect, useRef, useState } from "react";

/** A new tracker reports "starting" until its first sample is saved, normally about 3 seconds. */
export const CAPTURE_STARTUP_GRACE_MS = 15_000;
export const CAPTURE_STARTUP_RECHECK_MS = 2_000;

/**
 * True while a just-started tracker is still taking its first sample. The
 * regular refresh is 30 seconds apart, so the state is re-read sooner here.
 * A tracker that is still "starting" after the grace is a real problem and
 * stops being excused.
 */
export function useCaptureStartupGrace(starting: boolean, recheck: () => void): boolean {
  const [expired, setExpired] = useState(false);
  const recheckRef = useRef(recheck);
  recheckRef.current = recheck;
  useEffect(() => {
    if (!starting) return undefined;
    setExpired(false);
    const interval = setInterval(() => recheckRef.current(), CAPTURE_STARTUP_RECHECK_MS);
    const deadline = setTimeout(() => {
      clearInterval(interval);
      setExpired(true);
    }, CAPTURE_STARTUP_GRACE_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(deadline);
      setExpired(false);
    };
  }, [starting]);
  return starting && !expired;
}
