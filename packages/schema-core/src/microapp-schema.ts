export const microAppJsonSchema = {
  $id: "https://camille.dev/schemas/microapp-v1.json",
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object", additionalProperties: false,
  required: ["schemaVersion", "id", "version", "routes"],
  properties: {
    schemaVersion: { const: "1.0.0" },
    id: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
    version: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    name: { type: "string", minLength: 1 },
    routes: { type: "array", minItems: 1, items: { $ref: "#/$defs/route" } }
  },
  $defs: {
    jsonValue: { anyOf: [{ type: "string" }, { type: "number" }, { type: "boolean" }, { type: "null" }, { type: "array", items: { $ref: "#/$defs/jsonValue" } }, { type: "object", additionalProperties: { $ref: "#/$defs/jsonValue" } }] },
    /**
     * Forward-compatibility bag for presentational objects.
     *
     * Closing every object to unknown properties makes each additive change a breaking one: an
     * older runtime rejects a newer schema outright rather than ignoring a field it does not know.
     * Keys must be namespaced, and the bag exists only where an unknown field is a layout tweak.
     * Security-relevant objects — integrity, capabilities, origins, isolation — stay closed, because
     * there a typo is a vulnerability rather than a cosmetic difference.
     */
    extensions: { type: "object", propertyNames: { pattern: "^x-[a-z0-9][a-z0-9-]*$" }, additionalProperties: { $ref: "#/$defs/jsonValue" } },
    component: { type: "object", additionalProperties: false, required: ["type"], properties: { type: { type: "string", minLength: 1 }, id: { type: "string", minLength: 1 }, permission: { type: "string", minLength: 1 }, props: { type: "object", additionalProperties: { $ref: "#/$defs/jsonValue" } }, children: { type: "array", items: { $ref: "#/$defs/component" } }, dataSource: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1 }, params: { type: "object", additionalProperties: { $ref: "#/$defs/jsonValue" } } } }, ext: { $ref: "#/$defs/extensions" } } },
    route: { type: "object", additionalProperties: false, required: ["path", "root"], properties: { path: { type: "string", pattern: "^/" }, title: { type: "string", minLength: 1 }, titleKey: { type: "string", minLength: 1 }, requiredPermissions: { type: "array", uniqueItems: true, items: { type: "string", minLength: 1 } }, root: { $ref: "#/$defs/component" }, ext: { $ref: "#/$defs/extensions" } } }
  }
} as const;

const identifier = { type: "string", pattern: "^[a-z][a-z0-9.-]*$" } as const;
const federationName = { type: "string", pattern: "^[A-Za-z_$][A-Za-z0-9_$.-]*$" } as const;
const nonNegative = { type: "integer", minimum: 0 } as const;
export const integratedManifestJsonSchema = {
  $id: "https://camille.dev/schemas/integrated-manifest-v1.json",
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object", additionalProperties: false,
  required: ["manifestVersion", "id", "version", "runtimeRange", "framework", "entry", "routes", "capabilities"],
  properties: {
    manifestVersion: { const: "1.0.0" }, id: identifier,
    version: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" },
    runtimeRange: { type: "string", pattern: "^(>=|>|=)?\\d+\\.\\d+\\.\\d+(\\s+(<|<=)\\d+\\.\\d+\\.\\d+)?$" },
    framework: { enum: ["react", "vue", "angular", "other"] }, entry: { type: "string", minLength: 1 },
    entryType: { enum: ["module", "html"] },
    federation: { type: "object", additionalProperties: false, required: ["remoteName", "exposedModule"], properties: { remoteName: federationName, exposedModule: { type: "string", pattern: "^\\./[^\\s]+$" }, remoteEntry: { type: "string", minLength: 1 }, remoteType: { enum: ["script", "module"] }, shareScope: identifier, integrity: { $ref: "#/$defs/integrity" }, moduleIntegrity: { $ref: "#/$defs/moduleIntegrity" } }, allOf: [{ if: { type: "object", properties: { moduleIntegrity: true }, required: ["moduleIntegrity"] }, then: { type: "object", properties: { remoteType: { const: "module" } }, required: ["remoteType"] } }] },
    routes: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false, required: ["path", "title"], properties: { path: { type: "string", pattern: "^/" }, title: { type: "string", minLength: 1 }, permission: { type: "string", minLength: 1 }, redirectTo: { type: "string", pattern: "^/" } } } },
    capabilities: { type: "array", uniqueItems: true, items: { type: "object", additionalProperties: false, required: ["name", "version"], properties: { name: { enum: ["navigation", "events.publish", "events.subscribe", "state.read", "state.write", "theme.read", "telemetry.emit", "logger", "http", "storage", "dialog", "notification", "i18n", "config", "feature-flags", "route.read", "route.write"] }, version: { type: "string", pattern: "^\\d+\\.\\d+$" } } } },
    events: { type: "object", additionalProperties: false, properties: { publish: { $ref: "#/$defs/events" }, subscribe: { $ref: "#/$defs/events" } } },
    state: { type: "object", additionalProperties: false, properties: { read: { $ref: "#/$defs/names" }, write: { $ref: "#/$defs/names" } } },
    services: { $ref: "#/$defs/names" }, permissions: { $ref: "#/$defs/names" },
    allowedOrigins: { type: "array", uniqueItems: true, items: { type: "string", pattern: "^(https://[A-Za-z0-9.-]+(?::\\d+)?|http://(localhost|127\\.0\\.0\\.1):\\d+)$" } },
    integrity: { $ref: "#/$defs/integrity" },
    moduleIntegrity: { $ref: "#/$defs/moduleIntegrity" },
    isolation: { type: "object", additionalProperties: false, required: ["mode"], properties: { mode: { enum: ["shadow-dom", "light-dom", "iframe"] }, sandbox: { $ref: "#/$defs/names" }, credentialMode: { enum: ["omit", "same-origin", "include"] }, originMode: { enum: ["same-origin", "cross-origin"] } } },
    routing: { type: "object", additionalProperties: false, required: ["mode"], properties: { mode: { enum: ["host", "memory", "hash", "query-sync", "iframe-history"] }, basePath: { type: "string", pattern: "^/" }, sync: { enum: ["none", "path", "query"] }, deepLink: { type: "boolean" } } },
    prefetch: { type: "object", additionalProperties: false, required: ["strategy"], properties: { strategy: { enum: ["none", "idle", "visible", "hover", "route-predictive", "eager"] }, network: { type: "object", additionalProperties: false, properties: { disableOnSaveData: { type: "boolean" }, minimumEffectiveType: { enum: ["2g", "3g", "4g"] } } }, budget: { type: "object", additionalProperties: false, properties: { maxBytes: nonNegative, maxConcurrent: { type: "integer", minimum: 1 } } }, prewarmContainer: { type: "boolean" } } },
    sharedDependencies: { type: "object", additionalProperties: { type: "object", additionalProperties: false, properties: { requiredVersion: { type: "string", minLength: 1 }, singleton: { type: "boolean" }, strictVersion: { type: "boolean" }, fallback: { enum: ["bundle", "reject"] } } } },
    instancePolicy: { type: "object", additionalProperties: false, properties: { multiple: { type: "boolean" }, maximum: { type: "integer", minimum: 1 }, stateScope: { enum: ["application", "instance"] } } },
    cachePolicy: { enum: ["retain", "unmount", "retain-dom", "retain-runtime", "snapshot-state"] },
    composition: { type: "object", additionalProperties: false, properties: { allowChildren: { type: "boolean" }, allowedChildren: { $ref: "#/$defs/names" }, maximumDepth: { type: "integer", minimum: 0 } } },
    budgets: { type: "object", additionalProperties: false, properties: { htmlBytes: nonNegative, remoteEntryBytes: nonNegative, initialJsBytes: nonNegative, initialCssBytes: nonNegative, requestCount: nonNegative, mountMs: nonNegative, activateMs: nonNegative, deactivateMs: nonNegative, unmountMs: nonNegative, longTaskMs: nonNegative, heapGrowthBytes: nonNegative, activeTimers: nonNegative, activeListeners: nonNegative } },
    compatibility: { type: "object", additionalProperties: false, properties: { manifest: { $ref: "#/$defs/compatibility" }, events: { $ref: "#/$defs/compatibility" }, capabilities: { $ref: "#/$defs/compatibility" }, deprecatedAfter: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } },
    rollout: { type: "object", additionalProperties: false, properties: { channel: { type: "string", minLength: 1 }, canaryPercent: { type: "number", minimum: 0, maximum: 100 }, fallbackVersion: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" }, tenantOverrides: { type: "object", additionalProperties: { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" } }, killSwitch: { type: "boolean" } } },
    ssr: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" }, entry: { type: "string", minLength: 1 }, hydration: { enum: ["full", "islands", "none"] }, timeoutMs: nonNegative } },
    offlineCache: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" }, manifestStrategy: { enum: ["network-first", "stale-while-revalidate"] }, assetStrategy: { enum: ["cache-first", "stale-while-revalidate"] }, maxAgeSeconds: nonNegative, lastKnownGood: { type: "boolean" } } }
  },
  allOf: [
    {
      if: { type: "object", properties: { entryType: { const: "html" } }, required: ["entryType"] },
      then: {
        type: "object",
        properties: { federation: true },
        required: ["federation"]
      }
    },
    {
      if: { type: "object", properties: { federation: true }, required: ["federation"] },
      then: { type: "object", properties: { entryType: { const: "html" } }, required: ["entryType"] }
    },
    {
      if: { type: "object", properties: { moduleIntegrity: true }, required: ["moduleIntegrity"] },
      then: { type: "object", properties: { entryType: { enum: ["module"] } } }
    },
    { if: { type: "object", properties: { isolation: { type: "object", properties: { mode: { const: "iframe" } }, required: ["mode"] } }, required: ["isolation"] }, then: { type: "object", properties: { routing: { type: "object", properties: { mode: { enum: ["iframe-history", "hash", "query-sync"] } } } } } }
  ],
  $defs: {
    names: { type: "array", uniqueItems: true, items: { type: "string", minLength: 1 } },
    events: { type: "array", items: { type: "object", additionalProperties: false, required: ["topic", "payloadSchema"], properties: { topic: { type: "string", minLength: 1 }, version: { type: "string", pattern: "^\\d+\\.\\d+$" }, payloadSchema: { type: "object" } } } },
    integrity: { type: "object", additionalProperties: false, required: ["algorithm", "digest"], properties: { algorithm: { enum: ["sha256", "sha384", "sha512"] }, digest: { type: "string", pattern: "^[A-Za-z0-9+/]+={0,2}$", minLength: 4 } } },
    moduleIntegrity: { type: "object", minProperties: 1, propertyNames: { pattern: "^(?:https://[A-Za-z0-9.-]+(?::\\d+)?/|\\./|\\.\\./)[^\\s]+$" }, additionalProperties: { $ref: "#/$defs/integrity" } },
    compatibility: { enum: ["none", "backward", "forward", "full"] }
  }
} as const;
