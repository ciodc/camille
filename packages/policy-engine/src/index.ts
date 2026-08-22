export interface PolicyRequest { appId: string; capability: string; action: string; resource: string; attributes?: Record<string, unknown> }
export interface PolicyRule { appId: string | "*"; capability: string; action: string | "*"; resource: string | "*"; effect: "allow" | "deny" }
export interface AuditEvent extends PolicyRequest { decision: "allow" | "deny"; timestamp: string }
export interface AuditSink { record(event: AuditEvent): void | Promise<void> }

/**
 * Ships authorization decisions to a collector in batches. Deny events flush immediately, because
 * the record of a refused action is the one an incident review will ask for first.
 */
export interface TransportAuditSinkOptions {
  /** Bounded retries for a failed batch before it is abandoned. Defaults to 5. */
  maxRetries?: number; endpoint: string; fetcher?: typeof fetch; batchSize?: number; flushIntervalMs?: number; maxQueue?: number; /** Notified on each failed send. The batch is retried, not dropped, unless retries are exhausted. */ onFailure?: (error: unknown, batch: readonly AuditEvent[]) => void }
export class TransportAuditSink implements AuditSink {
  private queue: AuditEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  constructor(private readonly options: TransportAuditSinkOptions) {}
  record(event: AuditEvent): void {
    if (this.queue.length >= (this.options.maxQueue ?? 1000)) this.queue.shift();
    this.queue.push(event);
    if (event.decision === "deny" || this.queue.length >= (this.options.batchSize ?? 25)) { void this.flush(); return; }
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
        headers: { "content-type": "application/json" }, body: JSON.stringify({ events: batch })
      });
      if (!response.ok) throw new Error(`Audit transport failed: ${response.status}`);
      this.attempt = 0;
    } catch (error) {
      this.options.onFailure?.(error, batch);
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

/** Fans one decision out to several sinks; one failing sink never suppresses the others. */
export class CompositeAuditSink implements AuditSink {
  constructor(private readonly sinks: readonly AuditSink[]) {}
  async record(event: AuditEvent): Promise<void> {
    await Promise.allSettled(this.sinks.map(async (sink) => sink.record(event)));
  }
}
export class PolicyDeniedError extends Error { constructor(readonly request: PolicyRequest) { super(`Policy denied ${request.appId} ${request.capability}:${request.action} on ${request.resource}`); this.name = "PolicyDeniedError"; } }
export class PolicyEngine {
  constructor(private readonly rules: readonly PolicyRule[], private readonly audit: AuditSink) {}
  async authorize(request: PolicyRequest): Promise<void> { const matches = this.rules.filter((rule) => (rule.appId === "*" || rule.appId === request.appId) && rule.capability === request.capability && (rule.action === "*" || rule.action === request.action) && (rule.resource === "*" || rule.resource === request.resource)); const decision = matches.some((rule) => rule.effect === "deny") || !matches.some((rule) => rule.effect === "allow") ? "deny" : "allow"; await this.audit.record({ ...request, decision, timestamp: new Date().toISOString() }); if (decision === "deny") throw new PolicyDeniedError(request); }
}
