/**
 * Identity contract for the shell.
 *
 * Permissions must arrive from a source the client cannot author. A build-time constant or a
 * default permission set is indistinguishable, at runtime, from a user who granted themselves
 * access, so this module fails closed: when no subject can be resolved the caller receives an
 * empty permission set rather than a convenient default.
 */
export interface IdentitySubject {
  subjectId: string;
  tenantId?: string;
  permissions: readonly string[];
  attributes?: Readonly<Record<string, unknown>>;
  /** Epoch milliseconds after which the subject must be resolved again. */
  expiresAt?: number;
}

export interface IdentityProvider {
  /** Resolves the current subject, or undefined when the caller is not authenticated. */
  resolve(signal?: AbortSignal): Promise<IdentitySubject | undefined>;
}

/** The subject used whenever identity cannot be established. Grants nothing. */
export const anonymousSubject: IdentitySubject = Object.freeze({ subjectId: "anonymous", permissions: Object.freeze([]) as readonly string[] });

export interface EndpointIdentityProviderOptions {
  /** Same-origin session endpoint. Permissions are issued by the server, never by the bundle. */
  endpoint: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  /** Re-resolve this long before expiry. Defaults to 60s. */
  refreshSkewMs?: number;
  onError?: (error: unknown) => void;
}

function isSubject(value: unknown): value is IdentitySubject {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<IdentitySubject>;
  return typeof candidate.subjectId === "string" && candidate.subjectId.length > 0
    && Array.isArray(candidate.permissions) && candidate.permissions.every((permission) => typeof permission === "string");
}

/**
 * Resolves the subject from a same-origin session endpoint and caches it until shortly before
 * expiry. Credentials are included because this is the one call that is *about* the session;
 * every other platform fetch stays credential-free.
 */
export class EndpointIdentityProvider implements IdentityProvider {
  private cached: IdentitySubject | undefined;
  private cachedUntil = 0;
  private inflight: Promise<IdentitySubject | undefined> | undefined;
  constructor(private readonly options: EndpointIdentityProviderOptions) {}

  async resolve(signal?: AbortSignal): Promise<IdentitySubject | undefined> {
    const now = Date.now();
    if (this.cached && now < this.cachedUntil) return this.cached;
    this.inflight ??= this.load(signal).finally(() => { this.inflight = undefined; });
    return this.inflight;
  }

  private async load(signal?: AbortSignal): Promise<IdentitySubject | undefined> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("Identity resolution timeout")), this.options.timeoutMs ?? 5000);
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const response = await (this.options.fetcher ?? fetch).call(globalThis, this.options.endpoint, {
        signal: controller.signal, credentials: "same-origin", redirect: "error", headers: { accept: "application/json" }
      });
      if (response.status === 401 || response.status === 403) { this.cache(undefined); return undefined; }
      if (!response.ok) throw new Error(`Identity request failed: ${response.status}`);
      const payload: unknown = await response.json();
      if (!isSubject(payload)) throw new Error("Identity response did not describe a subject");
      this.cache(payload);
      return payload;
    } catch (error) {
      this.options.onError?.(error);
      // Fail closed: an unreachable identity service grants nothing.
      this.cache(undefined);
      return undefined;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }

  private cache(subject: IdentitySubject | undefined): void {
    this.cached = subject;
    const skew = this.options.refreshSkewMs ?? 60_000;
    this.cachedUntil = subject?.expiresAt ? Math.max(Date.now(), subject.expiresAt - skew) : 0;
  }
}

/** Wraps a fixed subject. Intended for tests and local development, never for production hosts. */
export class StaticIdentityProvider implements IdentityProvider {
  constructor(private readonly subject: IdentitySubject | undefined) {}
  async resolve(): Promise<IdentitySubject | undefined> { return this.subject; }
}
