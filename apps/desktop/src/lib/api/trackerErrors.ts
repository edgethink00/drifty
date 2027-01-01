const TRACKER_DATABASE_UNAVAILABLE = "tracker_database_unavailable";
// Native text for SQLite's SQLITE_IOERR. A full disk has its own message.
const TRACKER_STORAGE_IO_ERROR = "tracker returned an error: disk I/O error";
// Native text for a read that got no answer; the time limit follows it.
const TRACKER_READ_TIMEOUT_PREFIX = "tracker serve request timed out after ";
// The worker can still be preparing the database when the first retry runs.
export const TRACKER_DATABASE_READ_RETRY_DELAYS_MS = [15_000, 15_000] as const;

export function isTrackerDatabaseUnavailable(error: unknown): boolean {
  return error instanceof TrackerInvokeError && error.code === TRACKER_DATABASE_UNAVAILABLE;
}

/**
 * A failed read that can succeed later on the same database. A storage I/O
 * error stays an ordinary, reported error everywhere else: unlike an
 * unavailable database, it is never hidden from the person.
 */
export function isRecoverableTrackerReadError(error: unknown): boolean {
  return isTrackerDatabaseUnavailable(error) || (error instanceof TrackerInvokeError && error.storageIoFailed);
}

/**
 * A failed read worth one more try once another activity read has succeeded.
 * A timeout belongs here but not above: each blind retry could hold the
 * one-at-a-time tracker for the whole time limit again.
 */
export function canReadAfterDatabaseAnswers(error: unknown): boolean {
  return isRecoverableTrackerReadError(error) || isTrackerReadTimeout(error);
}

export function isTrackerReadTimeout(error: unknown): boolean {
  return error instanceof TrackerInvokeError && error.timedOut;
}

export async function retryTrackerDatabaseRead<T>(read: () => Promise<T>, isCurrent: () => boolean): Promise<T> {
  for (const delayMs of TRACKER_DATABASE_READ_RETRY_DELAYS_MS) {
    try {
      return await read();
    } catch (error) {
      if (!isRecoverableTrackerReadError(error) || !isCurrent()) throw error;
      await new Promise<void>(resolve => window.setTimeout(resolve, delayMs));
      if (!isCurrent()) throw error;
    }
  }
  return read();
}

export type SubscribeToDatabaseRead = (listener: (startedAt: number) => void) => () => void;
const databaseReadListeners = new Set<(startedAt: number) => void>();

export const subscribeToTrackerDatabaseRead: SubscribeToDatabaseRead = (listener) => {
  databaseReadListeners.add(listener);
  return () => { databaseReadListeners.delete(listener); };
};

/**
 * After a failed read, runs once when an activity read that started later
 * succeeds. Nothing is polled. Returns a function that stops waiting.
 */
export function afterNextTrackerDatabaseRead(error: unknown, run: () => void): () => void {
  if (!canReadAfterDatabaseAnswers(error)) return () => {};
  const failedAt = performance.now();
  const stop = subscribeToTrackerDatabaseRead((startedAt) => {
    if (startedAt <= failedAt) return;
    stop();
    run();
  });
  return stop;
}

/** Only called for a native result from a guarded activity read. */
export function confirmTrackerDatabaseRead(startedAt: number): void {
  for (const listener of databaseReadListeners) listener(startedAt);
}

export class TrackerInvokeError extends Error {
  readonly code: typeof TRACKER_DATABASE_UNAVAILABLE | null;
  readonly storageIoFailed: boolean;
  readonly timedOut: boolean;

  constructor(command: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(`${command} failed: ${message}`);
    this.name = "TrackerInvokeError";
    this.code = cause === TRACKER_DATABASE_UNAVAILABLE ? TRACKER_DATABASE_UNAVAILABLE : null;
    this.storageIoFailed = cause === TRACKER_STORAGE_IO_ERROR;
    this.timedOut = typeof cause === "string" && cause.startsWith(TRACKER_READ_TIMEOUT_PREFIX);
  }
}
