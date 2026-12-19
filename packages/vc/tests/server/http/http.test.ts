import { linkSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppServer, screenDocument } from "../../../src/server/http/http.js";
import { Hub } from "../../../src/server/session/hub.js";
import { SessionFiles } from "../../../src/server/session/session-files.js";
import { tempDir } from "../helpers.js";

const CAP = "c".repeat(32);

let server: AppServer;
let hub: Hub;
let files: SessionFiles;

beforeEach(async () => {
  const root = tempDir();
  const runtime = join(root, "runtime-dist");
  mkdirSync(runtime, { recursive: true });
  writeFileSync(join(runtime, "runtime.js"), "window.vcRuntime=1");
  writeFileSync(join(runtime, "frame.css"), "body{}");
  files = new SessionFiles(root, "app-session");
  hub = new Hub({
    files,
    context: { cwd: "/repo", forkOf: null, sessionId: null },
    screenUrl: (id) => server.screenUrl(id),
    graceMs: 50,
  });
  server = new AppServer({ hub, screenCap: CAP, runtimeDist: runtime, pageOrigin: "app://kladler" });
  await server.listen();
});

afterEach(async () => {
  await server.close();
});

const get = (url: string) => fetch(url, { redirect: "manual" });
/** A path on the screen-only listener. */
const sget = (path: string) => get(server.screenOrigin + path);

describe("server/http.ts bind", () => {
  it("listens on 127.0.0.1 only", () => {
    const screens = server.screens.address() as { address: string; port: number };
    expect(screens.address).toBe("127.0.0.1");
    expect(server.screenOrigin).toBe(`http://127.0.0.1:${screens.port}`);
  });
});

describe("server/http.ts headers", () => {
  it("the live port is one of vc's own ports, never proxied to or compared", () => {
    expect(server.ports).toHaveLength(2);
    expect(server.ports[1]).toBe(server.live.livePort);
  });
  it("screen route: on the screen port, CSP with nonce, no network, framed by Klådler's page only", async () => {
    const shown = hub.screens.show("layout.html", "<h2>Pick</h2><script>alert(1)</script>");
    const id = hub.screens.current()!.id;
    // Cross-origin to the page: that isolates the frame without a sandbox attribute.
    expect(new URL(server.screenUrl(id)).origin).toBe(server.screenOrigin);
    const r = await get(server.screenUrl(id));
    expect(r.status).toBe(200);
    const csp = r.headers.get("content-security-policy")!;
    expect(csp).toMatch(/script-src 'nonce-[^']+'/);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-ancestors app://kladler");
    expect(csp).not.toContain("frame-ancestors 'self'");
    expect(csp).toContain("img-src 'self' data:");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-site");
    expect(r.headers.get("x-frame-options")).toBeNull();
    const nonce = /nonce-([^']+)/.exec(csp)![1]!;
    const body = await r.text();
    expect(body).toContain(`<script nonce="${nonce}">window.vcRuntime=1</script>`);
    hub.screens.cancel("stopped");
    await shown;
  });
  it("screen route needs the screen cap", async () => {
    void hub.screens.show("a.html", "<p>x</p>");
    const id = hub.screens.current()!.id;
    expect((await sget(`/cap/${"k".repeat(32)}/${id}/`)).status).toBe(403);
    expect((await sget(`/cap/${CAP}/unknown-id/`)).status).toBe(404);
    // Without the slash, relative files/ would resolve outside the screen's folder.
    expect((await sget(`/cap/${CAP}/${id}`)).status).toBe(404);
    hub.screens.cancel("stopped");
  });
  it("the screen port serves screens and nothing else", async () => {
    void hub.screens.show("a.html", "<p>x</p>");
    const id = hub.screens.current()!.id;
    expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(200);
    expect((await sget("/")).status).toBe(404);
    expect((await sget("/assets/app.js")).status).toBe(404);
    hub.screens.cancel("stopped");
  });
});

describe("server/http.ts files", () => {
  it("serves a regular file; ../, dotfile, symlink and hardlink get 404", async () => {
    writeFileSync(join(files.content, "shot.png"), "png");
    writeFileSync(join(files.content, ".secret"), "s");
    writeFileSync(join(files.dir, "outside.txt"), "o");
    writeFileSync(join(files.dir, "outside.png"), "o");
    symlinkSync(join(files.dir, "outside.png"), join(files.content, "link.png"));
    writeFileSync(join(files.content, "hard-src.png"), "h");
    linkSync(join(files.content, "hard-src.png"), join(files.content, "hard.png"));
    void hub.screens.show("a.html", '<img src="files/shot.png">');
    const id = hub.screens.current()!.id;
    const f = (n: string) => sget(`/cap/${CAP}/${id}/files/${n}`).then((r) => r.status);
    expect(await f("shot.png")).toBe(200);
    // The screen's relative files/ resolves to this route.
    expect(new URL("files/shot.png", server.screenUrl(id)).href).toBe(
      `${server.screenOrigin}/cap/${CAP}/${id}/files/shot.png`,
    );
    // Same origin as the screen frame that shows them, so same-origin CORP holds.
    expect((await sget(`/cap/${CAP}/${id}/files/shot.png`)).headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect((await sget(`/cap/wrong-cap/${id}/files/shot.png`)).status).toBe(403);
    expect((await sget(`/cap/${CAP}/unknown-id/files/shot.png`)).status).toBe(404);
    expect((await sget(`/cap/${CAP}/files/shot.png`)).status).toBe(404);
    expect(await f("..%2Foutside.png")).toBe(404);
    expect(await f(".secret")).toBe(404);
    expect(await f("link.png")).toBe(404);
    expect(await f("hard.png")).toBe(404);
    expect([403, 404]).toContain(await f(""));
    hub.screens.cancel("stopped");
  });
  it("serves images only, each under a sandboxing CSP: a saved screen or script is a 404", async () => {
    void hub.screens.show("earlier.html", "<script>alert(1)</script>");
    writeFileSync(join(files.content, "app.js"), "alert(1)");
    writeFileSync(join(files.content, "data.json"), "{}");
    writeFileSync(join(files.content, "shot.png"), "png");
    writeFileSync(
      join(files.content, "logo.svg"),
      "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
    );
    void hub.screens.show("b.html", '<img src="files/shot.png">');
    const id = hub.screens.current()!.id;
    const f = (n: string) => sget(`/cap/${CAP}/${id}/files/${n}`);
    // A screen that jumps to files/earlier.html would otherwise load it as a plain page, scripts on.
    expect((await f("earlier.html")).status).toBe(404);
    expect((await f("app.js")).status).toBe(404);
    expect((await f("data.json")).status).toBe(404);
    for (const [name, type] of [
      ["shot.png", "image/png"],
      ["logo.svg", "image/svg+xml"],
    ] as const) {
      const r = await f(name);
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe(type);
      expect(r.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    hub.screens.cancel("stopped");
  });
  it("a screen file deleted while open answers 404 and vc keeps serving", async () => {
    void hub.screens.show("gone.html", "<p>x</p>");
    const id = hub.screens.current()!.id;
    expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(200);
    rmSync(join(files.content, "gone.html"));
    expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(404);
    // The listener is still up: the next request is answered, not refused.
    expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(404);
    hub.screens.cancel("stopped");
  });
  it("a read that throws in the screen route answers 500 instead of reaching the process", async () => {
    void hub.screens.show("boom.html", "<p>x</p>");
    const id = hub.screens.current()!.id;
    const html = hub.screens.html.bind(hub.screens);
    hub.screens.html = () => {
      throw new Error("EIO");
    };
    try {
      expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(500);
    } finally {
      hub.screens.html = html;
    }
    expect((await sget(`/cap/${CAP}/${id}/`)).status).toBe(200);
    hub.screens.cancel("stopped");
  });
  it("a screen brought back from an earlier run reads files from that run's folder", async () => {
    const old = new SessionFiles(tempDir(), "earlier-run");
    const path = old.writeScreen("lantern-v5.html", '<img src="files/1.png">');
    writeFileSync(join(old.content, "1.png"), "old");
    // This run pasted its own 1.png: the restored screen must still get the earlier run's.
    writeFileSync(join(files.content, "1.png"), "new");
    hub.restoreScreens({ screens: [{ file: "lantern-v5.html", path }], pending: false });
    const id = hub.screens.history()[0]!.id;
    const r = await get(new URL("files/1.png", server.screenUrl(id)).href);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("old");
  });
});

describe("server/http.ts screenDocument", () => {
  it("wraps a fragment and injects into a full document", () => {
    expect(screenDocument("<p>x</p>", "c", "j", "n")).toContain(
      '<main id="vc-screen"><p>x</p></main><script nonce="n">j</script>',
    );
    const full = screenDocument("<!DOCTYPE html><html><head></head><body><p>y</p></body></html>", "c", "j", "n");
    expect(full).toContain("<style>c</style></head>");
    expect(full).toContain('<script nonce="n">j</script></body>');
  });
  it("puts a runtime or CSS holding $& or $' in as written", () => {
    const full = screenDocument(
      "<html><head></head><body><p>y</p></body></html>",
      'a::before{content:"$&"}',
      's.replace(/x/, "$&$\'")',
      "n",
    );
    expect(full).toContain('<style>a::before{content:"$&"}</style></head>');
    expect(full).toContain('<script nonce="n">s.replace(/x/, "$&$\'")</script></body>');
  });
});

describe("server/http.ts screen runtime", () => {
  it("reads the screen runtime once and keeps it", async () => {
    const runtimeJs = join(server["opts"].runtimeDist, "runtime.js");
    void hub.screens.show("a.html", "<p>a</p>");
    const screenHtml = async () => (await get(server.screenUrl(hub.screens.current()!.id))).text();
    expect(await screenHtml()).toContain("window.vcRuntime=1");
    writeFileSync(runtimeJs, "window.vcRuntime=2");
    expect(await screenHtml()).toContain("window.vcRuntime=1");
  });
});
