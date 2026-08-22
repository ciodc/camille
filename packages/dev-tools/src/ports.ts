import { createServer } from "node:net";
import type { ChildProcess } from "node:child_process";

export const assertPortAvailable = (port: number, label = `port ${port}`): Promise<void> => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", (error: NodeJS.ErrnoException) => {
    server.close();
    if (error.code === "EADDRINUSE") return reject(new Error(`${label} is already in use; stop the existing development server first`));
    reject(error);
  });
  server.listen(port, "127.0.0.1", () => server.close((error) => error ? reject(error) : resolve()));
});

export const allocateEphemeralPort = async (excludedPorts: ReadonlySet<number> = new Set()): Promise<number> => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = await new Promise<number>((resolve, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 0 }, () => {
        const address = server.address();
        server.close((error) => error ? reject(error) : resolve(typeof address === "object" && address ? address.port : 0));
      });
    });
    if (port && !excludedPorts.has(port)) return port;
  }
  throw new Error("Unable to allocate an available development port");
};

export const waitForHttp = async (url: string, child?: ChildProcess, timeoutMs = 30_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) throw new Error(`Development process exited before readiness: ${url}`);
    try {
      const remaining = Math.max(1, deadline - Date.now());
      if ((await fetch(url, { signal: AbortSignal.timeout(remaining) })).ok) return;
    } catch { /* retry until the shared deadline expires */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
};
