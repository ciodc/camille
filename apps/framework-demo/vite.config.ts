import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));
const workspace = (packageName: string) => path.resolve(root, `../../packages/${packageName}/src/index.ts`);

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@camille/bridge-core": workspace("bridge-core"),
      "@camille/capability-manager": workspace("capability-manager"),
      "@camille/event-bus": workspace("event-bus"),
      "@camille/module-loader": workspace("module-loader"),
      "@camille/observability": workspace("observability"),
      "@camille/platform-services": workspace("platform-services"),
      "@camille/policy-engine": workspace("policy-engine"),
      "@camille/sandbox-runtime": workspace("sandbox-runtime"),
      "@camille/schema-core": workspace("schema-core"),
      "@camille/shadow-host": workspace("shadow-host"),
      "@camille/state-bridge": workspace("state-bridge")
    }
  },
  server: { host: "127.0.0.1", port: 4175 },
  preview: { host: "127.0.0.1", port: 4175 }
});