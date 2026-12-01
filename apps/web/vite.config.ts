import { defineConfig } from "vitest/config";

// The web calls same-origin /api. In development (and `vite preview`) Vite forwards it to the
// Coherence API (apps/api/src/server.ts, port 8787 by default). Override with COHERENCE_API_URL.
// In production, serve the built app and the API behind the same origin. Mock mode never calls /api.
const api = { "/api": { target: process.env.COHERENCE_API_URL ?? "http://localhost:8787", changeOrigin: true } };

export default defineConfig({
  base: "./",
  server: {
    port: 5173,
    proxy: api,
  },
  preview: {
    proxy: api,
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
  },
});
