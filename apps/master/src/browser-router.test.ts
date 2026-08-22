import { describe, expect, it, vi } from "vitest";
import { BrowserRouterAdapter } from "./browser-router.js";

describe("BrowserRouterAdapter", () => {
  it("hydrates the initial path and restores popstate navigation", async () => {
    const listeners = new Map<string, () => void>();
    const win = { location: { pathname: "/initial" }, history: { pushState: vi.fn(), replaceState: vi.fn() }, addEventListener: vi.fn((name: string, fn: () => void) => listeners.set(name, fn)), removeEventListener: vi.fn() };
    const navigate = vi.fn(async () => undefined);
    const router = new BrowserRouterAdapter(win, navigate);
    await router.start();
    expect(navigate).toHaveBeenCalledWith("/initial", { history: "none" });
    win.location.pathname = "/restored";
    listeners.get("popstate")?.();
    expect(navigate).toHaveBeenCalledWith("/restored", { history: "none" });
  });
  it("writes browser history exactly once after successful navigation", async () => { const win = { location: { pathname: "/" }, history: { pushState: vi.fn(), replaceState: vi.fn() }, addEventListener: vi.fn(), removeEventListener: vi.fn() }; const navigate = vi.fn(async () => undefined); const router = new BrowserRouterAdapter(win, navigate); await router.go("/users"); expect(navigate).toHaveBeenCalledWith("/users", { history: "none" }); expect(win.history.pushState).toHaveBeenCalledOnce(); });
});
