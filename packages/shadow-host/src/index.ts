export interface ShadowHost { shadowRoot: ShadowRoot; target: HTMLElement; destroy(): void }
export type ElementFactory = (tag: string) => HTMLElement;
export type DomIsolationMode = "shadow-dom" | "light-dom" | "iframe";

export function createShadowHost(host: HTMLElement, theme: Readonly<Record<string, string>>, createElement: ElementFactory = (tag) => document.createElement(tag)): ShadowHost {
  const shadowRoot = host.shadowRoot ?? host.attachShadow({ mode: "open" }); const style = createElement("style"); const target = createElement("div"); target.setAttribute?.("data-camille-subapp-root", "");
  style.textContent = `:host{${Object.entries(theme).map(([key, value]) => `--camille-${key}:${value};`).join("")}}`;
  shadowRoot.append(style, target);
  let destroyed = false;
  return { shadowRoot, target, destroy: () => { if (!destroyed) { destroyed = true; shadowRoot.replaceChildren(); } } };
}

export function createLightDomHost(host: HTMLElement, theme: Readonly<Record<string, string>>, createElement: ElementFactory = (tag) => document.createElement(tag)): ShadowHost {
  const shadowRoot = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const slot = document.createElement("slot");
  shadowRoot.replaceChildren(slot);
  const target = createElement("div");
  target.setAttribute?.("data-camille-subapp-root", "");
  target.setAttribute?.("data-camille-isolation", "light-dom");
  for (const [key, value] of Object.entries(theme)) target.style.setProperty(`--camille-${key}`, value);
  host.appendChild(target);
  let destroyed = false;
  return { shadowRoot, target, destroy: () => { if (!destroyed) { destroyed = true; target.remove(); shadowRoot.replaceChildren(); } } };
}

export function createIsolatedHost(host: HTMLElement, theme: Readonly<Record<string, string>>, mode: DomIsolationMode = "shadow-dom"): ShadowHost {
  return mode === "light-dom" ? createLightDomHost(host, theme) : createShadowHost(host, theme);
}
