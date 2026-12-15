/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const BACKEND = "http://127.0.0.1:8765";

export default defineConfig(({ mode }) => ({
  // GitHub Pages serves the demo from /<repository>/, so its workflow sets VITE_BASE.
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
  build: {
    // The real build is served by the Python package; the demo is a site of its own.
    outDir:
      mode === "demo" ? "dist" : mode === "web" ? "dist-web" : "../backend/dj_organizer/static",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      // The backend only answers its own origin, so the proxy speaks for it.
      "/api": { target: BACKEND, changeOrigin: true, headers: { origin: BACKEND } },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
}));
