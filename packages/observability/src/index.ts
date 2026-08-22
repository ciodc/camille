export interface TelemetryRecord { name: string; timestamp: string; durationMs?: number; appId?: string; correlationId?: string; status: "ok" | "error"; attributes?: Record<string, unknown>; error?: string }
export interface TelemetryExporter { emit(record: TelemetryRecord): void | Promise<void> }
/**
 * Emission is deliberately fire-and-forget. Awaiting the exporter would put an operator-owned
 * network call on the mount path, so a slow collector would stall sub-app lifecycle and an
 * exporter throw would surface as a lifecycle failure.
 */
export interface TelemetryOptions { now?: () => number; queueLimit?: number; onDropped?: (dropped: number) => void; onExportError?: (error: unknown) => void }
export class Telemetry {
  private pending = 0;
  private dropped = 0;
  private readonly now: () => number;
  private readonly queueLimit: number;
  constructor(private readonly exporter: TelemetryExporter, optionsOrNow: TelemetryOptions | (() => number) = {}) {
    const options = typeof optionsOrNow === "function" ? { now: optionsOrNow } : optionsOrNow;
    this.now = options.now ?? Date.now;
    this.queueLimit = options.queueLimit ?? 512;
    this.options = options;
  }
  private readonly options: TelemetryOptions;
  /** Records dropped because the queue was saturated, for health reporting. */
  get droppedCount(): number { return this.dropped; }
  private enqueue(record: TelemetryRecord): void {
    if (this.pending >= this.queueLimit) { this.dropped += 1; this.options.onDropped?.(this.dropped); return; }
    this.pending += 1;
    void (async () => {
      try { await this.exporter.emit(record); }
      catch (error) { this.options.onExportError?.(error); }
      finally { this.pending -= 1; }
    })();
  }
  async span<T>(name: string, context: { appId?: string; correlationId?: string; attributes?: Record<string, unknown> }, operation: () => T | Promise<T>): Promise<T> {
    const started = this.now();
    try {
      const result = await operation();
      this.enqueue({ name, ...context, timestamp: new Date().toISOString(), durationMs: this.now() - started, status: "ok" });
      return result;
    } catch (error) {
      this.enqueue({ name, ...context, timestamp: new Date().toISOString(), durationMs: this.now() - started, status: "error", error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }
  /** Resolves once in-flight exports settle. Intended for tests and for page-unload flushing. */
  async flush(): Promise<void> { while (this.pending > 0) await new Promise((resolve) => setTimeout(resolve, 0)); }
}

/** Batching exporter that coalesces records and posts them to a collector without blocking callers. */
export interface BatchingExporterOptions {
  /** Bounded retries for a failed batch before it is abandoned. Defaults to 5. */
  maxRetries?: number; endpoint: string; fetcher?: typeof fetch; batchSize?: number; flushIntervalMs?: number; maxQueue?: number }
export class BatchingTelemetryExporter implements TelemetryExporter {
  private queue: TelemetryRecord[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  constructor(private readonly options: BatchingExporterOptions) {}
  emit(record: TelemetryRecord): void {
    if (this.queue.length >= (this.options.maxQueue ?? 1000)) this.queue.shift();
    this.queue.push(record);
    if (this.queue.length >= (this.options.batchSize ?? 25)) { void this.flush(); return; }
    this.timer ??= setTimeout(() => { void this.flush(); }, this.options.flushIntervalMs ?? 5000);
  }
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (this.queue.length === 0) return;
    const batch = this.queue;
    this.queue = [];
    try {
      const response = await (this.options.fetcher ?? fetch).call(globalThis, this.options.endpoint, {
        method: "POST", credentials: "omit", redirect: "error", keepalive: true,
        headers: { "content-type": "application/json" }, body: JSON.stringify({ records: batch })
      });
      if (!response.ok) throw new Error(`Telemetry transport failed: ${response.status}`);
      this.attempt = 0;
    } catch {
      this.requeue(batch);
    }
  }

  /**
   * Returns a failed batch to the front of the queue and schedules a bounded, backing-off retry.
   *
   * Dequeuing before sending drops the batch on any failure, so a collector outage silently erases
   * exactly the reports an incident needs. Retries are bounded so a permanently unreachable
   * collector cannot pin the queue forever.
   */
  private requeue(batch: typeof this.queue): void {
    this.queue = [...batch, ...this.queue].slice(-(this.options.maxQueue ?? 1000));
    if (this.attempt >= (this.options.maxRetries ?? 5)) { this.attempt = 0; return; }
    const backoff = Math.min(30_000, (this.options.flushIntervalMs ?? 5000) * 2 ** this.attempt);
    this.attempt += 1;
    this.timer ??= setTimeout(() => { void this.flush(); }, backoff);
  }
}
export type HealthStatus = "healthy" | "degraded" | "unhealthy";
export interface HealthRecord { status: HealthStatus; reason?: string; updatedAt: string }
export class HealthRegistry { private records = new Map<string, HealthRecord>(); set(appId: string, status: HealthStatus, reason?: string): void { this.records.set(appId, { status, reason, updatedAt: new Date().toISOString() }); } get(appId: string): HealthRecord | undefined { return this.records.get(appId); } snapshot(): Record<string, HealthRecord> { return Object.fromEntries(this.records); } }
export class LoadBudgetError extends Error { constructor(readonly phase: string, readonly durationMs: number, readonly limitMs: number) { super(`${phase} exceeded load budget: ${durationMs}ms > ${limitMs}ms`); this.name = "LoadBudgetError"; } }
export class LoadBudget { constructor(private readonly limits: Record<string, number>) {} assert(phase: string, durationMs: number): void { const limit = this.limits[`${phase}Ms`] ?? this.limits[phase]; if (limit !== undefined && durationMs > limit) throw new LoadBudgetError(phase, durationMs, limit); } }
export type CircuitState = "closed" | "open" | "half-open";
export class CircuitBreaker { private failures = 0; private openedAt = 0; state: CircuitState = "closed"; constructor(private readonly options: { failureThreshold: number; resetMs: number }, private readonly now: () => number = Date.now) {} async execute<T>(operation: () => T | Promise<T>): Promise<T> { if (this.state === "open") { if (this.now() - this.openedAt < this.options.resetMs) throw new Error("Circuit breaker is open"); this.state = "half-open"; } try { const result = await operation(); this.failures = 0; this.state = "closed"; return result; } catch (error) { this.failures++; if (this.failures >= this.options.failureThreshold || this.state === "half-open") { this.state = "open"; this.openedAt = this.now(); } throw error; } } }
export function correlationId(random: () => string = () => crypto.randomUUID()): string { return random(); }
