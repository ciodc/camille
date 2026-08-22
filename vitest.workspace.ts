import { defineConfig } from "vitest/config";

// Root config used by `pnpm coverage`, which runs every workspace suite in one process so a single
// coverage report covers the whole platform. Per-package `pnpm test` remains the fast inner loop.
export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "packages/*/src/**/*.test.tsx", "apps/*/src/**/*.test.ts", "apps/*/src/**/*.test.tsx"],
    // Files that parse HTML entries opt into happy-dom; keep its resource loading off here too,
    // otherwise fixture stylesheets are fetched over the real network during coverage runs.
    environmentOptions: {
      happyDOM: {
        settings: {
          disableJavaScriptFileLoading: true,
          disableJavaScriptEvaluation: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true
        }
      }
    },
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov", "json-summary", "cobertura"],
      reportsDirectory: "coverage",
      include: ["packages/*/src/**/*.ts", "packages/*/src/**/*.tsx"],
      exclude: ["**/*.test.ts", "**/*.test.tsx", "**/dist/**", "packages/dev-tools/**", "**/*.d.ts"],
      // Ratcheted to just below current measured coverage: the gate exists to stop regression,
      // and should be raised as suites fill in rather than set aspirationally and disabled.
      thresholds: {
        statements: 70,
        branches: 60,
        functions: 65,
        lines: 80
      }
    }
  }
});
