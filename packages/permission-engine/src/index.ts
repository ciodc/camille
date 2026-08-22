export interface PermissionSubject {
  permissions: Iterable<string>;
  attributes?: Readonly<Record<string, unknown>>;
}

export type PermissionPolicy = (subject: Readonly<{ permissions: ReadonlySet<string>; attributes: Readonly<Record<string, unknown>> }>) => boolean;
export type PermissionChangeListener = (subject: Readonly<{ permissions: ReadonlySet<string>; attributes: Readonly<Record<string, unknown>> }>) => void;

export class PermissionEngine {
  private permissions: ReadonlySet<string>;
  private attributes: Readonly<Record<string, unknown>>;
  private readonly policies = new Map<string, PermissionPolicy>();
  private readonly listeners = new Set<PermissionChangeListener>();

  constructor(subject: PermissionSubject) {
    this.permissions = new Set(subject.permissions);
    this.attributes = Object.freeze({ ...(subject.attributes ?? {}) });
  }

  registerPolicy(permission: string, policy: PermissionPolicy): this {
    if (this.policies.has(permission)) throw new Error(`Policy "${permission}" is already registered`);
    this.policies.set(permission, policy);
    return this;
  }

  replaceSubject(subject: PermissionSubject): void {
    this.permissions = new Set(subject.permissions);
    this.attributes = Object.freeze({ ...(subject.attributes ?? {}) });
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  onChange(listener: PermissionChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subject(): Readonly<{ permissions: ReadonlySet<string>; attributes: Readonly<Record<string, unknown>> }> {
    return this.snapshot();
  }

  has(permission: string): boolean {
    if (!permission) return true;
    if (this.permissions.has(permission)) return true;
    return this.policies.get(permission)?.(this.snapshot()) ?? false;
  }

  private snapshot(): Readonly<{ permissions: ReadonlySet<string>; attributes: Readonly<Record<string, unknown>> }> {
    return { permissions: this.permissions, attributes: this.attributes };
  }
}
