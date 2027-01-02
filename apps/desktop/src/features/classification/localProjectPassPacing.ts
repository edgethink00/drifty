/** An automatic pass starts no further batch after this; the next one continues. */
const AUTOMATIC_RUN_MS = 20 * 60_000;
/** A pass this short is no burden; the next one may follow at once. */
const SHORT_RUN_MS = 60_000;
const MAX_REST_MS = 6 * 60 * 60_000;
const TRIES_IN_A_BATCH = 2;
const AUTOMATIC_TRIES = 3;

/**
 * Keeps automatic project passes from occupying a computer that runs the model
 * itself. Held in memory: a restarted app may try once more.
 */
export class LocalProjectPassPacing {
  private scope = "";
  private restUntil = 0;
  private readonly failures = new Map<string, number>();

  /** Another model, account or setting starts over. */
  useScope(scope: string): void {
    if (scope === this.scope) return;
    this.scope = scope;
    this.restUntil = 0;
    this.failures.clear();
  }

  resting(now: number): boolean {
    // A clock set back must not extend the rest.
    return now < this.restUntil && this.restUntil - now <= MAX_REST_MS;
  }

  outOfTime(startedAt: number, now: number): boolean {
    return now - startedAt >= AUTOMATIC_RUN_MS;
  }

  /** Rest as long as the pass ran: one slow batch can outlast the limit above. */
  finished(startedAt: number, now: number): void {
    const ran = now - startedAt;
    if (ran < SHORT_RUN_MS) return;
    const rest = Math.min(ran, MAX_REST_MS);
    this.restUntil = Math.max(this.resting(now) ? this.restUntil : 0, now + rest);
  }

  answered(keys: readonly string[]): void {
    for (const key of keys) this.failures.delete(key);
  }

  unanswered(keys: readonly string[]): void {
    for (const key of keys) this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
  }

  /**
   * New activities first, then a batch that failed before, then its activities one
   * by one so that one of them cannot hold back the rest. An automatic pass leaves
   * out what failed alone as well; a pass the person asks for still tries it.
   */
  batches<T>(items: readonly T[], keyOf: (item: T) => string, size: number, automatic: boolean): T[][] {
    const tries = (item: T) => this.failures.get(keyOf(item)) ?? 0;
    const split = (group: readonly T[], count: number) => Array.from({ length: Math.ceil(group.length / count) }, (_, i) => group.slice(i * count, (i + 1) * count));
    return [
      ...split(items.filter((item) => tries(item) === 0), size),
      ...split(items.filter((item) => tries(item) > 0 && tries(item) < TRIES_IN_A_BATCH), size),
      ...split(items.filter((item) => tries(item) >= TRIES_IN_A_BATCH && (!automatic || tries(item) < AUTOMATIC_TRIES)), 1),
    ];
  }
}
