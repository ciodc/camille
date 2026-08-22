import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { camilleViteRemote } from "@camille/dev-tools/vite";

export default defineConfig({
  plugins: [vue(), camilleViteRemote("/src/microapp.ts")],
  server: { host: "127.0.0.1", port: Number(process.env.VITE_CAMILLE_DEV_PORT ?? 4177) },
  preview: { host: "127.0.0.1", port: Number(process.env.VITE_CAMILLE_DEV_PORT ?? 4177) }
});
