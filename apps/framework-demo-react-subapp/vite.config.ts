import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { camilleViteRemote } from "@camille/dev-tools/vite";

export default defineConfig({
  plugins: [react(), camilleViteRemote("/src/microapp.tsx")],
  server: { host: "127.0.0.1", port: Number(process.env.VITE_CAMILLE_DEV_PORT ?? 4176) },
  preview: { host: "127.0.0.1", port: Number(process.env.VITE_CAMILLE_DEV_PORT ?? 4176) }
});
