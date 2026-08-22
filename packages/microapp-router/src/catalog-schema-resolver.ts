import type { CatalogResolutionContext, DynamicCatalogResolver } from "@camille/module-loader/control-plane";
import { parseSchemaIntegrity, type ResolvedSchemaLocation, type SchemaResolver } from "./index.js";

export interface CatalogSchemaResolverOptions {
  /** Resolver that already governs module delivery, reused so both planes share one decision. */
  catalog: DynamicCatalogResolver;
  /** Builds the catalog URL for an application. */
  catalogUrl: (appId: string) => string;
  /** Subject and tenant the rollout decision is made for. */
  context: (appId: string) => CatalogResolutionContext;
}

/**
 * Resolves a schema through the same catalog record that selects the module version.
 *
 * One record, one signature, one version for both planes: a schema publish is canaried, killed and
 * rolled back by the mechanism that already governs code, instead of reaching users through a
 * static URL that nothing versions.
 */
export class CatalogSchemaResolver implements SchemaResolver {
  constructor(private readonly options: CatalogSchemaResolverOptions) {}

  async resolve(appId: string, signal?: AbortSignal): Promise<ResolvedSchemaLocation> {
    const channel = await this.options.catalog.resolve(this.options.catalogUrl(appId), this.options.context(appId), signal);
    if (!channel.schemaUrl) throw new Error(`Catalog version ${channel.version} for "${appId}" declares no schema`);
    return { url: channel.schemaUrl, version: channel.version, integrity: parseSchemaIntegrity(channel.schemaIntegrity) };
  }
}
