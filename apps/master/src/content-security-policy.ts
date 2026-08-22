const loopbackHosts = new Set(["localhost", "127.0.0.1"]);

export function parseCspConnectOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean).map((item) => {
    const parsed = new URL(item);
    const loopback = parsed.protocol === "http:" && loopbackHosts.has(parsed.hostname) && Boolean(parsed.port);
    if (parsed.origin !== item || (parsed.protocol !== "https:" && !loopback)) {
      throw new Error(`VITE_ALLOWED_ORIGINS contains an invalid remote origin: ${item}`);
    }
    return parsed.origin;
  }))];
}

/** CSP required by the enforced shim: remote modules are fetched, verified, then executed as blobs. */
export function createContentSecurityPolicy(connectOrigins: readonly string[] = []): string {
  const connectSource = ["'self'", ...connectOrigins].join(" ");
  return `default-src 'self'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src ${connectSource}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`;
}
