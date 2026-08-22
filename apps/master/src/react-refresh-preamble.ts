/**
 * Installs the React Fast Refresh globals before any component module is evaluated.
 *
 * Vite normally injects this as an inline `<script>` in index.html, but the shell ships a CSP of
 * `script-src 'self' blob:` with no `'unsafe-inline'`, so the browser blocks it. Every module that
 * `@vitejs/plugin-react` transforms then throws "can't detect preamble" — its guard is
 * `if (!window.$RefreshReg$) throw`.
 *
 * Two constraints shape this file:
 *
 * 1. It must be imported first in the entry. ES modules evaluate depth-first in source user, so
 *    this is the only way to run before an eagerly imported `.tsx` module body.
 * 2. It must stay synchronous. A top-level `await` makes the module async, and the spec does not
 *    gate a later sibling's evaluation on an async sibling settling — so the guard would still
 *    see an unset `$RefreshReg$`. The runtime injection is therefore fired without awaiting.
 *
 * Inert in a production build, where Fast Refresh is not present.
 */
declare global {
  interface Window {
    __vite_plugin_react_preamble_installed__?: boolean;
    $RefreshReg$?: (type: unknown, id?: string) => void;
    $RefreshSig$?: () => (type: unknown) => unknown;
  }
}

if (import.meta.hot && !window.__vite_plugin_react_preamble_installed__) {
  window.$RefreshReg$ = () => undefined;
  window.$RefreshSig$ = () => (type: unknown) => type;
  window.__vite_plugin_react_preamble_installed__ = true;
  const refreshUrl = "/@react-refresh";
  void import(/* @vite-ignore */ refreshUrl)
    .then((refresh: { injectIntoGlobalHook(target: Window): void }) => refresh.injectIntoGlobalHook(window))
    .catch((error: unknown) => console.error("[camille] React Fast Refresh unavailable", error));
}

export {};
