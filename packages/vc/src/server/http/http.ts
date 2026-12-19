import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { LiveProxy } from "../live/live-proxy.js";
import type { Hub } from "../session/hub.js";
import { RECORD_SCREEN } from "../session/records-view.js";
import { escapeHtml } from "../util/escape-html.js";
import { pathnameOf, plainHeaders, safeEqual, screenHeaders } from "./auth.js";
import { FILE_CSP, IMAGE_TYPES, safeFile } from "./files.js";

export const HOST = "127.0.0.1";

export type AppServerOptions = {
  hub: Hub;
  /** Separate secret for the screen frames: it reads screens and files, nothing else. */
  screenCap: string;
  runtimeDist: string;
  /** The origin of the page that shows the session (Klådler's window, plan 0d4a): the only one that may frame screens and Live. */
  pageOrigin: string;
  /** Klådler's key for Live: its window's frame loads carry it, since its page is cross-site to the live port. */
  liveKey?: string;
  /** Extra loopback ports (such as sibling sessions in `--pool`) the Live proxy must never forward or route to. */
  reservedPorts?: () => number[];
};

function nonce(): string {
  return randomBytes(16).toString("base64");
}

/** Wraps a screen fragment (or full document) in the frame CSS and the nonce'd runtime. */
export function screenDocument(fragment: string, css: string, runtimeJs: string, scriptNonce: string): string {
  const style = `<style>${css}</style>`;
  const script = `<script nonce="${escapeHtml(scriptNonce)}">${runtimeJs.replace(/<\/script/gi, "<\\/script")}</script>`;
  if (/^\s*(<!doctype|<html)/i.test(fragment)) {
    // Function replacers: a `$&` or `$'` in the CSS or the runtime stays as written.
    let doc = /<\/head>/i.test(fragment) ? fragment.replace(/<\/head>/i, () => `${style}</head>`) : style + fragment;
    doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${script}</body>`) : doc + script;
    return doc;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${style}</head><body><main id="vc-screen">${fragment}</main>${script}</body></html>`;
}

/**
 * vc's loopback listeners for the frames of Klådler's page. `screens` serves only the screen frames and their files,
 * behind the screen cap: its own port makes every screen cross-origin to the page, so the frame needs no `sandbox`
 * attribute to stay isolated. `live` proxies the app open in the Live pane. The page reaches the session over its
 * port (plan 0d3), not over HTTP.
 */
export class AppServer {
  readonly screens: Server;
  private screenPort = 0;
  private runtime: { css: string; js: string } | null = null;
  private liveJs: string | null = null;
  /** The live port: the app open in the Live pane, proxied so the pane can frame it. */
  readonly live: LiveProxy;

  constructor(private opts: AppServerOptions) {
    this.live = new LiveProxy({
      runtimeJs: () => {
        if (this.liveJs === null) this.liveJs = readFileSync(join(this.opts.runtimeDist, "live.js"), "utf8");
        return this.liveJs;
      },
      appOrigins: () => this.appOrigins,
      reservedPorts: () => [this.screenPort, ...(this.opts.reservedPorts?.() ?? [])],
      ...(this.opts.liveKey ? { kladlerKey: this.opts.liveKey } : {}),
    });
    this.screens = createServer((req, res) => this.screenRoute(req, res));
  }

  /** Starts the screen listener and the live port, each on a free loopback port. */
  async listen(): Promise<void> {
    this.screenPort = await new Promise<number>((resolve, reject) => {
      this.screens.once("error", reject);
      this.screens.listen(0, HOST, () => resolve((this.screens.address() as AddressInfo).port));
    });
    await this.live.listen();
  }

  /** Where screen frames load from: a port of its own, so a different origin from the page. */
  get screenOrigin(): string {
    return `http://${HOST}:${this.screenPort}`;
  }

  /** vc's own ports on loopback: the screen listener and the live port. Never compared or proxied to. */
  get ports(): number[] {
    return [this.screenPort, this.live.livePort];
  }

  /** Prefix of every screen and screen file URL; only the compare browser's mockup pages may load it. */
  get capPrefix(): string {
    return `${this.screenOrigin}/cap/${this.opts.screenCap}/`;
  }

  /** The page's origin, as a list for CSP: the only one allowed to frame a screen or the live port. */
  get appOrigins(): string[] {
    return [this.opts.pageOrigin];
  }

  /**
   * Absolute `<screen origin>/cap/<cap>/<id>/`. The trailing slash makes a screen's relative
   * `files/<name>` resolve to `<id>/files/<name>`, read from that screen's own folder.
   */
  screenUrl(id: string): string {
    return `${this.screenOrigin}/cap/${this.opts.screenCap}/${id}/`;
  }

  async close(): Promise<void> {
    this.screens.closeAllConnections?.();
    if (this.screens.listening) await new Promise<void>((resolve) => this.screens.close(() => resolve()));
    await this.live.close();
  }

  /** The screen frame's CSS (dist/runtime/frame.css). */
  frameCss(): string {
    return this.loadRuntime().css;
  }

  private loadRuntime(): { css: string; js: string } {
    if (!this.runtime) {
      const dir = this.opts.runtimeDist;
      this.runtime = {
        css: readFileSync(join(dir, "frame.css"), "utf8"),
        js: readFileSync(join(dir, "runtime.js"), "utf8"),
      };
    }
    return this.runtime;
  }

  private send(res: ServerResponse, status: number, headers: Record<string, string>, body: string | Buffer): void {
    res.writeHead(status, headers);
    res.end(body);
  }

  /** The screen listener: `/cap/<cap>/<id>/` and `/cap/<cap>/<id>/files/<name>`, nothing else. */
  private screenRoute(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== "GET" && req.method !== "HEAD") {
      this.send(res, 405, plainHeaders(), "Method not allowed");
      return;
    }
    const cap = /^\/cap\/([^/]+)\/([^/]+)\/(?:files\/([^/]+))?$/.exec(pathnameOf(req.url ?? "/"));
    if (!cap?.[1] || !cap[2]) {
      this.send(res, 404, plainHeaders(), "Not found");
      return;
    }
    // A throw here would reach uncaughtException, which stops vc: a frame reload must never do that.
    try {
      this.capRoute(res, cap[1], cap[2], cap[3]);
    } catch {
      if (!res.headersSent) this.send(res, 500, plainHeaders(), "The screen could not be read");
      else res.destroy();
    }
  }

  /** `file` set: that file from the screen's folder; unset: the screen itself. */
  private capRoute(res: ServerResponse, cap: string, id: string, file?: string): void {
    if (!safeEqual(cap, this.opts.screenCap)) {
      this.send(res, 403, plainHeaders(), "Forbidden");
      return;
    }
    // A decision record's mockup copy (History, Decisions tab): the frame CSS around it, no runtime, read-only.
    if (RECORD_SCREEN.test(id)) {
      const rec = this.opts.hub.records.mockup(id);
      if (!rec) {
        this.send(res, 404, plainHeaders(), "Not found");
        return;
      }
      if (file !== undefined) {
        this.sendScreenFile(res, rec.dir, file);
        return;
      }
      let css: string;
      try {
        css = this.loadRuntime().css;
      } catch {
        this.send(res, 500, plainHeaders(), "dist/runtime is missing: run `npm run build`.");
        return;
      }
      const n = nonce();
      this.send(res, 200, screenHeaders(n, this.appOrigins), screenDocument(rec.html, css, "", n));
      return;
    }
    if (file !== undefined) {
      this.sendScreenFile(res, this.opts.hub.screens.filesDir(id), file);
      return;
    }
    const html = this.opts.hub.screens.html(id);
    if (html === null) {
      this.send(res, 404, plainHeaders(), "Not found");
      return;
    }
    let runtime: { css: string; js: string };
    try {
      runtime = this.loadRuntime();
    } catch {
      this.send(res, 500, plainHeaders(), "dist/runtime is missing: run `npm run build`.");
      return;
    }
    const n = nonce();
    this.send(res, 200, screenHeaders(n, this.appOrigins), screenDocument(html, runtime.css, runtime.js, n));
  }

  /**
   * `files/<name>` of a screen or a record's mockup copy: images only (IMAGE_TYPES), each under FILE_CSP.
   * Same origin as the screen frame that shows them (same-origin CORP from plainHeaders holds);
   * the secret screen cap in the path is what guards them. A file gone from disk is a 404.
   */
  private sendScreenFile(res: ServerResponse, dir: string | null, file: string): void {
    const type = IMAGE_TYPES[extname(file).toLowerCase()];
    const path = type && dir ? safeFile(dir, file) : null;
    if (!type || !path) {
      this.send(res, 404, plainHeaders(), "Not found");
      return;
    }
    let body: Buffer;
    try {
      body = readFileSync(path);
    } catch {
      this.send(res, 404, plainHeaders(), "Not found");
      return;
    }
    const headers: Record<string, string> = { ...plainHeaders(type), "Content-Security-Policy": FILE_CSP };
    delete headers["X-Frame-Options"];
    this.send(res, 200, headers, body);
  }
}
