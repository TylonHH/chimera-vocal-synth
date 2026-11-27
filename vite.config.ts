import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2022", sourcemap: true },
  // renders and clips land in out/: ffmpeg and the OS can hold them while they are written
  server: { host: "127.0.0.1", port: 5317, strictPort: true, allowedHosts: true, watch: { ignored: ["**/out/**", "**/public/shows/**"] } },
  preview: { host: "127.0.0.1", port: 5318, strictPort: true, allowedHosts: true },
});
