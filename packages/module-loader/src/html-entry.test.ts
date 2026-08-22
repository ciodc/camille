// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { parseHtmlEntry } from "./html-entry.js";

describe("parseHtmlEntry", () => {
  it("resolves a marked federation remote and stylesheet assets", () => {
    const document = parseHtmlEntry(`<!doctype html>
      <html><head>
        <base href="/users/1.2.0/">
        <title> Users Remote </title>
        <link rel="stylesheet" href="assets/app.css" integrity="sha384-YWJjZA==" crossorigin="anonymous">
        <link rel="modulepreload" href="assets/chunk.js">
        <script src="assets/remoteEntry.js" data-camille-federation="users" integrity="sha384-ZWZnaA=="></script>
      </head><body><div id="app"></div></body></html>`, "https://cdn.example.com/index.html");

    expect(document.baseUrl).toBe("https://cdn.example.com/users/1.2.0/");
    expect(document.title).toBe("Users Remote");
    expect(document.stylesheets).toEqual([{
      url: "https://cdn.example.com/users/1.2.0/assets/app.css",
      integrity: "sha384-YWJjZA==",
      crossOrigin: "anonymous",
      media: undefined
    }]);
    expect(document.modulePreloads).toEqual(["https://cdn.example.com/users/1.2.0/assets/chunk.js"]);
    expect(document.federationRemote).toEqual({
      url: "https://cdn.example.com/users/1.2.0/assets/remoteEntry.js",
      remoteName: "users",
      remoteType: "script",
      integrity: { algorithm: "sha384", digest: "ZWZnaA==" }
    });
  });

  it("recognizes ESM containers", () => {
    const document = parseHtmlEntry('<script type="module" src="./remoteEntry.js" data-camille-federation></script>', "https://cdn.example.com/app/index.html");
    expect(document.federationRemote?.remoteType).toBe("module");
  });

  it("ignores declarations the browser would never act on", () => {
    const document = parseHtmlEntry(`<!doctype html>
      <html><head>
        <!-- <base href="https://evil.example/"> -->
        <!-- <link rel="stylesheet" href="https://evil.example/injected.css"> -->
        <noscript><link rel="stylesheet" href="https://evil.example/noscript.css"></noscript>
        <template><script src="https://evil.example/remote.js" data-camille-federation="evil"></script></template>
        <link rel="stylesheet" href="assets/real.css">
      </head><body></body></html>`, "https://cdn.example.com/app/index.html");

    expect(document.baseUrl).toBe("https://cdn.example.com/app/index.html");
    expect(document.stylesheets).toEqual([expect.objectContaining({ url: "https://cdn.example.com/app/assets/real.css" })]);
    expect(document.federationRemote).toBeUndefined();
  });

  it("keeps attribute values containing angle brackets intact", () => {
    const document = parseHtmlEntry('<link rel="stylesheet" href="assets/app.css?range=a%3Eb">', "https://cdn.example.com/index.html");
    expect(document.stylesheets[0]!.url).toBe("https://cdn.example.com/assets/app.css?range=a%3Eb");
  });

  it("rejects ambiguous federation remotes", () => {
    expect(() => parseHtmlEntry(`
      <script src="./one.js" data-camille-federation="one"></script>
      <script src="./two.js" data-camille-federation="two"></script>
    `, "https://cdn.example.com/index.html")).toThrow("multiple");
  });
});