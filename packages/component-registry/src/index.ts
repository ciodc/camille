export type PropsValidator = (props: Readonly<Record<string, unknown>>) => true | readonly string[];

export interface ComponentRegistration<TComponent> {
  type: string;
  component: TComponent;
  version?: string;
  description?: string;
  /**
   * Validates the props a schema passes to this component.
   *
   * Envelope validation stops at "props is an object of JSON values", so without this any shape
   * reaches the component. Returning a list of messages rejects the node.
   */
  validateProps?: PropsValidator;
  /**
   * Props that carry a URL. Values are checked against {@link allowedProtocols} before the
   * component sees them, which is what keeps `javascript:` out of an href or an image source.
   */
  urlProps?: readonly string[];
  /** Defaults to http and https. */
  allowedProtocols?: readonly string[];
}

const defaultProtocols = ["http:", "https:"] as const;

export class ComponentPropsError extends Error {
  constructor(public readonly type: string, public readonly issues: readonly string[]) {
    super(`Invalid props for component "${type}": ${issues.join("; ")}`);
    this.name = "ComponentPropsError";
  }
}

export class ComponentRegistry<TComponent = unknown> {
  private readonly registrations = new Map<string, ComponentRegistration<TComponent>>();

  register(registration: ComponentRegistration<TComponent>): this {
    if (!registration.type.trim()) throw new Error("Component type cannot be empty");
    if (this.registrations.has(registration.type)) throw new Error(`Component type "${registration.type}" is already registered`);
    this.registrations.set(registration.type, Object.freeze({ ...registration }));
    return this;
  }

  resolve(type: string): TComponent {
    const registration = this.registrations.get(type);
    if (!registration) throw new Error(`Unknown component type "${type}"`);
    return registration.component;
  }

  describe(type: string): Readonly<ComponentRegistration<TComponent>> | undefined {
    return this.registrations.get(type);
  }

  list(): ReadonlyArray<Readonly<ComponentRegistration<TComponent>>> {
    return [...this.registrations.values()];
  }

  /**
   * The registered type names, for emitting a host registry that schemas are linked against.
   * Hosts should generate that artifact from here rather than maintaining it by hand, so it cannot
   * drift from what is actually registered.
   */
  types(): readonly string[] {
    return [...this.registrations.keys()];
  }

  /**
   * Second validation phase: the envelope schema proves the node is well formed, this proves the
   * props are meaningful for the component that will receive them. Returns the props unchanged so
   * it can sit directly in a render path.
   */
  validateProps(type: string, props: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
    const registration = this.registrations.get(type);
    if (!registration) throw new Error(`Unknown component type "${type}"`);
    const issues: string[] = [];

    for (const prop of registration.urlProps ?? []) {
      const value = props[prop];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string") { issues.push(`"${prop}" must be a URL string`); continue; }
      const allowed = registration.allowedProtocols ?? defaultProtocols;
      let protocol: string;
      // Relative URLs carry no protocol of their own and inherit the document's, so they are safe.
      try { protocol = new URL(value, "https://camille.invalid/").protocol; } catch { issues.push(`"${prop}" is not a valid URL`); continue; }
      if (!allowed.includes(protocol)) issues.push(`"${prop}" uses disallowed protocol "${protocol}"`);
    }

    const result = registration.validateProps?.(props);
    if (result !== undefined && result !== true) issues.push(...result);

    if (issues.length > 0) throw new ComponentPropsError(type, issues);
    return props;
  }
}
