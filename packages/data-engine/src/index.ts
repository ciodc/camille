export type DataSourceHandler<TContext, TResult = unknown> = (params: Readonly<Record<string, unknown>>, context: TContext) => Promise<TResult>;

/** Returns true when the value satisfies the contract, or a list of problems when it does not. */
export type DataContractValidator = (value: unknown) => true | readonly string[];

export interface DataSourceRegistration<TContext, TResult = unknown> {
  handler: DataSourceHandler<TContext, TResult>;
  /**
   * Validates the params a schema passes in. Schemas are authored against a source's contract,
   * and nothing else checks that they honour it.
   */
  validateParams?: DataContractValidator;
  /**
   * Validates what the source returns.
   *
   * Without this a backend shape change surfaces as a render crash inside a component several
   * layers away from the cause. Validating at the boundary names the source that broke.
   */
  validateResult?: DataContractValidator;
  /**
   * Whether the result is scoped to the current subject. Caching a user-scoped result across an
   * identity change is a cross-tenant leak, so callers must be able to tell the difference.
   */
  userScoped?: boolean;
  /** Advisory freshness for host-owned caches, in milliseconds. */
  maxAgeMs?: number;
  description?: string;
}

export class DataContractError extends Error {
  constructor(public readonly source: string, public readonly phase: "params" | "result", public readonly issues: readonly string[]) {
    super(`Data source "${source}" ${phase} failed its contract: ${issues.join("; ")}`);
    this.name = "DataContractError";
  }
}

export class DataSourceRegistry<TContext = undefined> {
  private readonly registrations = new Map<string, DataSourceRegistration<TContext>>();

  /** Accepts a bare handler, or a registration declaring the source's contract. */
  register(name: string, handlerOrRegistration: DataSourceHandler<TContext> | DataSourceRegistration<TContext>): this {
    if (!name.trim()) throw new Error("Data source name cannot be empty");
    if (this.registrations.has(name)) throw new Error(`Data source "${name}" is already registered`);
    const registration = typeof handlerOrRegistration === "function" ? { handler: handlerOrRegistration } : handlerOrRegistration;
    this.registrations.set(name, registration);
    return this;
  }

  /** The registered data-source names, for emitting a host registry. */
  names(): readonly string[] {
    return [...this.registrations.keys()];
  }

  describe(name: string): Readonly<DataSourceRegistration<TContext>> | undefined {
    return this.registrations.get(name);
  }

  /**
   * An unknown source and a params violation are caller errors, so they throw synchronously as
   * they always have. A result violation can only be discovered once the handler settles.
   */
  execute<TResult = unknown>(name: string, params: Readonly<Record<string, unknown>>, context: TContext): Promise<TResult> {
    const registration = this.registrations.get(name);
    if (!registration) throw new Error(`Unknown data source "${name}"`);

    const paramIssues = registration.validateParams?.(params);
    if (paramIssues !== undefined && paramIssues !== true) throw new DataContractError(name, "params", paramIssues);

    return registration.handler(params, context).then((result) => {
      const resultIssues = registration.validateResult?.(result);
      if (resultIssues !== undefined && resultIssues !== true) throw new DataContractError(name, "result", resultIssues);
      return result as TResult;
    });
  }
}
