import { fileURLToPath, URL } from "node:url";
import { createContentSecurityPolicy } from "../apps/master/src/content-security-policy.js";

export default {
  root: fileURLToPath(new URL("./verified-esm", import.meta.url)),
  server: {
    host: "127.0.0.1",
    port: 4185,
    strictPort: true,
    headers: { "Content-Security-Policy": createContentSecurityPolicy() }
  }
};
