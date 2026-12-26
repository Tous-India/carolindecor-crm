import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Unit tests for the pure rules the routes are built on: phone normalising,
 * spam detection, duplicate matching and lead counting.
 *
 * `server-only` is aliased to an empty module. Next resolves that specifier
 * at compile time; under vitest it would throw on import, and several
 * modules worth testing sit next to code that imports it.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Unit tests never touch a database. An address that refuses every
    // connection means one that tried would fail at once, instead of
    // reaching whatever .env.local happens to point at.
    env: { MONGODB_URI: "mongodb://127.0.0.1:1/unit_tests_never_connect" },
  },
});
