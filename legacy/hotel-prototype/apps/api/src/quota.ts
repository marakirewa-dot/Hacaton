export interface QuotaOptions {
  sessionLimit: number;
  instanceLimit: number;
  concurrency: number;
}

type Release = () => void | Promise<void>;

export interface QuotaStore {
  // Atomically acquire admission. Release ends the in-flight slot, not the window charge.
  take(session: string): Release | null | Promise<Release | null>;
}

export class ModelQuota implements QuotaStore {
  private windowEnds = 0;
  private instanceCalls = 0;
  private inFlight = 0;
  private readonly sessionCalls = new Map<string, number>();

  constructor(private readonly options: QuotaOptions, private readonly now: () => number = Date.now) {}

  take(session: string): (() => void) | null {
    const now = this.now();
    if (now >= this.windowEnds) {
      this.windowEnds = now + 60_000;
      this.instanceCalls = 0;
      this.sessionCalls.clear();
    }
    const count = this.sessionCalls.get(session) ?? 0;
    if (count >= this.options.sessionLimit || this.instanceCalls >= this.options.instanceLimit
      || this.inFlight >= this.options.concurrency) return null;
    this.sessionCalls.set(session, count + 1);
    this.instanceCalls++;
    this.inFlight++;
    return () => { this.inFlight--; };
  }
}
