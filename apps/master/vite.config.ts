import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { createContentSecurityPolicy, parseCspConnectOrigins } from "./src/content-security-policy.js";

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, fileURLToPath(new URL(".", import.meta.url)), "VITE_");
  const headers = {
    "Content-Security-Policy": createContentSecurityPolicy(parseCspConnectOrigins(environment.VITE_ALLOWED_ORIGINS ?? process.env.VITE_ALLOWED_ORIGINS))
  };
  return {
    plugins: [react()],
    publicDir: "../examples",
    resolve: {
      alias: {
        "@camille/module-loader": fileURLToPath(new URL("../../packages/module-loader/src/index.ts", import.meta.url)),
        "@camille/sandbox-runtime": fileURLToPath(new URL("../../packages/sandbox-runtime/src/index.ts", import.meta.url)),
        "@camille/shadow-host": fileURLToPath(new URL("../../packages/shadow-host/src/index.ts", import.meta.url))
      }
    },
    server: { port: 4172, headers },
    preview: { port: 4172, headers },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/vue") || id.includes("element-plus")) return "vue-vendor";
            if (id.includes("node_modules/react") || id.includes("antd")) return "react-vendor";
            return undefined;
          }
        }
      }
    }
  };
});
