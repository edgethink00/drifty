const TRACKER_DATABASE_UNAVAILABLE = "tracker_database_unavailable";
const TRACKER_DATABASE_READ_RETRY_MS = 15_000;

export function isTrackerDatabaseUnavailable(error: unknown): boolean {
  return error instanceof TrackerInvokeError && error.code === TRACKER_DATABASE_UNAVAILABLE;
}

export async function retryTrackerDatabaseRead<T>(read: () => Promise<T>, isCurrent: () => boolean): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!isTrackerDatabaseUnavailable(error) || !isCurrent()) throw error;
    await new Promise<void>(resolve => window.setTimeout(resolve, TRACKER_DATABASE_READ_RETRY_MS));
    if (!isCurrent()) throw error;
    return read();
  }
}

export class TrackerInvokeError extends Error {
  readonly code: typeof TRACKER_DATABASE_UNAVAILABLE | null;

  constructor(command: string, cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    super(`${command} failed: ${message}`);
    this.name = "TrackerInvokeError";
    this.code = cause === TRACKER_DATABASE_UNAVAILABLE ? TRACKER_DATABASE_UNAVAILABLE : null;
  }
}
