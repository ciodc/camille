import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import type { MicroAppManifest } from "./index.js";

/**
 * Compile-time proof that the runtime manifest type accepts a validated manifest.
 *
 * There are two manifest types: `IntegratedMicroAppManifest` is the contract the JSON Schema
 * validates, and `MicroAppManifest` is the runtime subset the kernel consumes. Hosts validate with
 * the first and pass the result to code typed against the second, so the two must stay compatible.
 *
 * They did not. `MicroAppManifest.events` declared `string[]` while the schema requires
 * `{ topic, version, payloadSchema }` descriptors, so the capability layer put objects in its
 * allow-set and refused every manifest-declared topic. Nothing caught it because the test fixtures
 * followed the type rather than the schema.
 *
 * These assertions fail the build the next time the two drift. They cost nothing at runtime: the
 * file emits no JavaScript.
 */
type Assert<T extends true> = T;

/** A validated manifest must be usable everywhere the runtime type is expected. */
type ValidatedIsUsableAtRuntime = Assert<IntegratedMicroAppManifest extends MicroAppManifest ? true : false>;

/** Field-by-field, for a failure message that names the field rather than the whole interface. */
type FieldMatches<K extends keyof MicroAppManifest & keyof IntegratedMicroAppManifest> =
  IntegratedMicroAppManifest[K] extends MicroAppManifest[K] ? true : false;

type IdMatches = Assert<FieldMatches<"id">>;
type VersionMatches = Assert<FieldMatches<"version">>;
type EntryMatches = Assert<FieldMatches<"entry">>;
type FrameworkMatches = Assert<FieldMatches<"framework">>;
type CapabilitiesMatch = Assert<FieldMatches<"capabilities">>;
type EventsMatch = Assert<FieldMatches<"events">>;
type StateMatches = Assert<FieldMatches<"state">>;
type RoutesMatch = Assert<FieldMatches<"routes">>;
type IsolationMatches = Assert<FieldMatches<"isolation">>;
type CachePolicyMatches = Assert<FieldMatches<"cachePolicy">>;
type InstancePolicyMatches = Assert<FieldMatches<"instancePolicy">>;

export type ManifestConformance = [
  ValidatedIsUsableAtRuntime,
  IdMatches, VersionMatches, EntryMatches, FrameworkMatches,
  CapabilitiesMatch, EventsMatch, StateMatches, RoutesMatch,
  IsolationMatches, CachePolicyMatches, InstancePolicyMatches
];
