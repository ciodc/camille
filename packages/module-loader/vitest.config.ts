import { defineConfig } from "vitest/config";

// Files that parse HTML entries opt into happy-dom with `@vitest-environment`.
// Resource loading stays off so parsing a fixture never reaches the network. happy-dom prints a
// NotSupportedError to stderr for each refused stylesheet; that output is the guard working, not a
// failure, and happy-dom emits it outside the console hooks vitest can filter.
export default defineConfig({
  test: {
    environmentOptions: {
      happyDOM: {
        settings: {
          disableJavaScriptFileLoading: true,
          disableJavaScriptEvaluation: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true
        }
      }
    }
  }
});
