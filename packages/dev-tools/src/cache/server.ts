import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { allocateEphemeralPort } from "../ports.js";
import type { CamilleDevApplication } from "../project.js";
import type { CachedApplication } from "./builder.js";

export interface CacheApplicationState {
  application: CamilleDevApplication;
  desiredFingerprint: string;
  effectiveFingerprint: string;
  manifest: () => Promise<Record<string, unknown>>;
  resolve: (fingerprint: string) => Promise<CachedApplication>;
}

export interface DevelopmentCacheGateway {
  port: number;
  origin: string;
  close: () => Promise<void>;
}

const mimeTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".map": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".woff": "font/woff", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
};
const send = (response: ServerResponse, status: number, body: string, contentType = "text/plain; charset=utf-8", origin = "*") => {
  response.writeHead(status, { "content-type": contentType, "cache-control": "no-store", "access-control-allow-origin": origin });
  response.end(body);
};

export async function startDevelopmentCacheGateway(options: { states: Map<string, CacheApplicationState>; hostOrigin: string; excludedPorts: ReadonlySet<number> }): Promise<DevelopmentCacheGateway> {
  let port = 0;
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
      if (url.pathname === "/health") return send(response, 200, JSON.stringify({ ok: true }), "application/json; charset=utf-8", options.hostOrigin);
      const manifestMatch = /^\/manifests\/([^/]+)\.json$/.exec(url.pathname);
      if (manifestMatch) {
        const state = options.states.get(decodeURIComponent(manifestMatch[1]!));
        if (!state) return send(response, 404, "Unknown application", "text/plain; charset=utf-8", options.hostOrigin);
        return send(response, 200, `${JSON.stringify(await state.manifest(), null, 2)}\n`, "application/json; charset=utf-8", options.hostOrigin);
      }
      const remoteMatch = /^\/remotes\/([^/]+)\/([a-f0-9]{64})(?:\/(.*))?$/.exec(url.pathname);
      if (!remoteMatch) return send(response, 404, "Not found", "text/plain; charset=utf-8", options.hostOrigin);
      const state = options.states.get(decodeURIComponent(remoteMatch[1]!));
      if (!state) return send(response, 404, "Unknown application", "text/plain; charset=utf-8", options.hostOrigin);
      const cached = await state.resolve(remoteMatch[2]!);
      const relative = remoteMatch[3] || "index.html";
      const artifactRoot = path.resolve(cached.artifactDirectory);
      const file = path.resolve(artifactRoot, relative);
      if (!file.startsWith(`${artifactRoot}${path.sep}`) && file !== artifactRoot) return send(response, 400, "Invalid artifact path", "text/plain; charset=utf-8", options.hostOrigin);
      const info = await stat(file);
      if (!info.isFile()) return send(response, 404, "Artifact not found", "text/plain; charset=utf-8", options.hostOrigin);
      const extension = path.extname(file).toLowerCase();
      response.writeHead(200, { "content-type": mimeTypes[extension] ?? "application/octet-stream", "cache-control": "no-store", "access-control-allow-origin": options.hostOrigin });
      response.end(await readFile(file));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      send(response, 503, JSON.stringify({ error: "Camille development cache unavailable", detail: message }), "application/json; charset=utf-8", options.hostOrigin);
    }
  });
  port = await allocateEphemeralPort(options.excludedPorts);
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve()); });
  return { port, origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}
