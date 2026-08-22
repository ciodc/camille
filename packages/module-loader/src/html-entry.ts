import type { FederationRemoteType, IntegrityMetadata } from "@camille/schema-core";

export interface HtmlStyleAsset {
  url: string;
  integrity?: string;
  crossOrigin?: string;
  media?: string;
}

export interface FederationRemoteHint {
  url: string;
  remoteName?: string;
  remoteType: FederationRemoteType;
  integrity?: IntegrityMetadata;
}

export interface HtmlEntryDocument {
  entryUrl: string;
  baseUrl: string;
  title?: string;
  stylesheets: HtmlStyleAsset[];
  modulePreloads: string[];
  federationRemote?: FederationRemoteHint;
}

/** Subset of DOMParser needed here, so hosts may inject an equivalent parser. */
export interface HtmlEntryParser { parseFromString(input: string, type: "text/html"): Document }
export interface HtmlEntryParseOptions { parser?: HtmlEntryParser }

function integrityMetadata(value: string | null): IntegrityMetadata | undefined {
  if (!value) return undefined;
  const match = /^(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(value.trim());
  if (!match) return undefined;
  return { algorithm: match[1] as IntegrityMetadata["algorithm"], digest: match[2]! };
}

function resolveUrl(value: string, baseUrl: string): string {
  return new URL(value, baseUrl).href;
}

/** Elements the browser would never act on are not metadata either. */
function inert(element: Element): boolean {
  return element.closest("noscript, template") !== null;
}

/**
 * Reads declared metadata from an HTML entry using a real HTML parser.
 * Scanning the source with regular expressions treated tags inside comments, `template` and
 * `noscript` as live declarations, and a `<base>` anywhere in the document rebased every asset
 * that followed. `DOMParser` neither executes scripts nor fetches subresources, so parsing an
 * untrusted document this way is inert.
 */
export function parseHtmlEntry(html: string, entryUrl: string, options: HtmlEntryParseOptions = {}): HtmlEntryDocument {
  const absoluteEntry = new URL(entryUrl).href;
  const parser = options.parser ?? (typeof DOMParser !== "undefined" ? new DOMParser() : undefined);
  if (!parser) throw new Error("HTML entry parsing requires a DOMParser implementation");
  const parsed = parser.parseFromString(html, "text/html");

  const baseElement = parsed.querySelector("base[href]");
  const baseHref = baseElement && !inert(baseElement) ? baseElement.getAttribute("href") : undefined;
  const baseUrl = baseHref ? resolveUrl(baseHref, absoluteEntry) : absoluteEntry;

  const stylesheets: HtmlStyleAsset[] = [];
  const modulePreloads: string[] = [];
  for (const link of parsed.querySelectorAll("link[href]")) {
    if (inert(link)) continue;
    const href = link.getAttribute("href");
    if (!href) continue;
    const rel = new Set((link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean));
    if (rel.has("stylesheet")) stylesheets.push({
      url: resolveUrl(href, baseUrl),
      integrity: link.getAttribute("integrity") ?? undefined,
      crossOrigin: link.getAttribute("crossorigin") ?? undefined,
      media: link.getAttribute("media") ?? undefined
    });
    if (rel.has("modulepreload")) modulePreloads.push(resolveUrl(href, baseUrl));
  }

  let federationRemote: FederationRemoteHint | undefined;
  for (const script of parsed.querySelectorAll("script[src]")) {
    if (inert(script)) continue;
    const marker = script.getAttribute("data-camille-federation") ?? script.getAttribute("data-module-federation");
    const src = script.getAttribute("src");
    if (marker === null || !src) continue;
    if (federationRemote) throw new Error("HTML entry declares multiple Module Federation remotes");
    const declaredType = script.getAttribute("data-camille-remote-type");
    const remoteType: FederationRemoteType = declaredType === "module" || script.getAttribute("type") === "module" ? "module" : "script";
    federationRemote = {
      url: resolveUrl(src, baseUrl),
      remoteName: marker || undefined,
      remoteType,
      integrity: integrityMetadata(script.getAttribute("integrity"))
    };
  }

  const title = parsed.querySelector("title")?.textContent?.replace(/\s+/g, " ").trim();
  return { entryUrl: absoluteEntry, baseUrl, title: title || undefined, stylesheets, modulePreloads, federationRemote };
}
