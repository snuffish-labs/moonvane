import { randomBytes } from "node:crypto";
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import type { Duplex } from "node:stream";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { checkLocalUrl, loopbackKey, parseRoute, portOf, ROUTE_PREFIX, routePath } from "../../shared/live-route.js";
import { pathnameOf, safeEqual } from "../http/auth.js";
import { escapeHtml } from "../util/escape-html.js";

export { loopbackKey, ROUTE_PREFIX };

export const LIVE_HOST = "127.0.0.1";

/** vc's own path on the live port: the live runtime is served here and never forwarded. */
export const LIVE_PREFIX = "/__vc/";
export const LIVE_RUNTIME_PATH = `${LIVE_PREFIX}live.js`;

/** Largest HTML page the proxy buffers to add the runtime; a larger one passes through unchanged. */
export const LIVE_HTML_MAX = 10 * 1024 * 1024;

/** A URL the Live pane may open: `checkLocalUrl`'s rule, and never one of vc's own ports. */
export function checkLiveUrl(raw: string, reservedPorts: number[]): URL {
  const u = checkLocalUrl(raw);
  if (reservedPorts.includes(portOf(u))) throw new Error("url is one of vc's own ports; point it at your app");
  return u;
}

/** Hop-by-hop headers (RFC 9110 7.6.1) and the ones the proxy sets itself. */
const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
]);

/**
 * The header Klådler's main process puts on its window's frame loads, with the key it gave vc (plan 0d4a). A web page
 * cannot add a header to a frame load, and a fetch with one is preflighted, so the header marks Klådler's own window.
 */
export const KLADLER_LIVE_HEADER = "x-kladler-live";

/**
 * Who may use the live port. Host must name it (no DNS rebinding); a browser request from another
 * origin (Origin not the live origin, or Sec-Fetch-Site cross-site or same-site from another loopback port) is
 * refused, so no other page or local server can reach the user's app through vc with the app's own Origin.
 * Klådler's page (`app://`) is cross-site to it, so its frame load is let in by `kladlerKey` in KLADLER_LIVE_HEADER.
 * When run standalone without `kladlerKey` (e.g. vc's own e2e harness over HTTP loopback), only an iframe load whose
 * Referer matches `appOrigins` is accepted as `same-site`.
 */
function isAllowedStandaloneIframe(headers: IncomingHttpHeaders, appOrigins: readonly string[] | undefined): boolean {
  if (!appOrigins?.length) return false;
  if (headers["sec-fetch-dest"] !== "iframe" || typeof headers.referer !== "string") return false;
  try {
    return appOrigins.includes(new URL(headers.referer).origin);
  } catch {
    return false;
  }
}

export function liveRequestAllowed(
  headers: IncomingHttpHeaders,
  livePort: number,
  kladlerKey?: string,
  appOrigins?: readonly string[],
): boolean {
  const host = headers.host;
  if (host !== `127.0.0.1:${livePort}` && host !== `localhost:${livePort}`) return false;
  const origin = headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) return false;
  const key = headers[KLADLER_LIVE_HEADER];
  if (kladlerKey !== undefined && typeof key === "string" && safeEqual(key, kladlerKey)) return true;
  const site = headers["sec-fetch-site"];
  if (site === undefined || site === "same-origin" || site === "none") return true;
  if (site === "same-site" && kladlerKey === undefined) return isAllowedStandaloneIframe(headers, appOrigins);
  return false;
}

/** Keeps only cookies carrying `cookiePrefix` and strips the prefix so upstream sees its own names. */
function filterCookies(raw: string | string[], cookiePrefix: string): string | null {
  const header = Array.isArray(raw) ? raw.join("; ") : raw;
  const kept: string[] = [];
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const name = trimmed.slice(0, eq).trim();
    if (!name.startsWith(cookiePrefix) || name.length <= cookiePrefix.length) continue;
    kept.push(`${name.slice(cookiePrefix.length)}${trimmed.slice(eq)}`);
  }
  return kept.length > 0 ? kept.join("; ") : null;
}

/**
 * Request headers for `target` (the app, or a server it calls): Host as `target`'s own, Origin and
 * Referer as the page's own origin `pageOrigin` (the app's), as if the browser had loaded the app itself.
 * When `cookiePrefix` is set, only cookies scoped to this Live proxy are forwarded, with the prefix stripped.
 */
export function upstreamHeaders(
  headers: IncomingHttpHeaders,
  target: URL,
  liveOrigin: string,
  pageOrigin = target.origin,
  cookiePrefix = "",
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || HOP.has(k) || k === KLADLER_LIVE_HEADER) continue;
    out[k] = v;
  }
  out.host = target.host;
  if (typeof out.origin === "string") out.origin = pageOrigin;
  if (typeof out.referer === "string" && out.referer.startsWith(liveOrigin))
    out.referer = pageOrigin + out.referer.slice(liveOrigin.length);
  if (cookiePrefix && out.cookie !== undefined) {
    const scoped = filterCookies(out.cookie, cookiePrefix);
    if (scoped !== null) out.cookie = scoped;
    else delete out.cookie;
  }
  // The page is decoded to add the runtime; ask for it plain (zlib handles a server that compresses anyway).
  out["accept-encoding"] = "identity";
  return out;
}

/**
 * A `Location` the browser may follow: the same path on the live port when it points at the app's own
 * origin (localhost and 127.0.0.1 alike, or relative), null when it leaves the app. Always absolute on
 * the live origin, so a path like `//elsewhere` cannot turn into another host. For a response from a
 * routed origin `routed`, a redirect on that origin stays routed.
 */
export function rewriteLocation(location: string, target: URL, liveOrigin: string, routed?: URL): string | null {
  let u: URL;
  try {
    u = new URL(location, routed ?? target);
  } catch {
    return null;
  }
  if (loopbackKey(u) === loopbackKey(target)) return liveOrigin + u.pathname + u.search + u.hash;
  if (routed && loopbackKey(u) === loopbackKey(routed)) return liveOrigin + routePath(u);
  return null;
}

/**
 * `Domain=localhost` would not match 127.0.0.1: a cookie the app sets stays a host cookie of the live port.
 * A routed origin's cookie with a path below `/` gets its route in front (`pathPrefix`), so it reaches
 * that server's path; `Path=/` stays, as a cookie on localhost is shared by every port there too.
 * When `cookiePrefix` is set, the cookie's name is prefixed so cookies on `127.0.0.1` (which RFC 6265 scopes
 * by host, not port) never bleed across sessions' Live proxies; `__Host-` / `__Secure-` names stay valid
 * in the browser while prefixed and are restored verbatim on the way back upstream.
 */
export function rewriteSetCookie(cookie: string, pathPrefix = "", crossSitePage = false, cookiePrefix = ""): string {
  let kept = cookie.replace(/;\s*domain=[^;]*/gi, "");
  if (cookiePrefix) {
    const semi = kept.indexOf(";");
    const head = semi >= 0 ? kept.slice(0, semi) : kept;
    const eq = head.indexOf("=");
    if (eq > 0) {
      const name = head.slice(0, eq).trim();
      if (name.length > 0) kept = `${cookiePrefix}${name}${head.slice(eq)}${semi >= 0 ? kept.slice(semi) : ""}`;
    }
  }
  // Under Klådler's page (app://) the pane is a third-party frame, where a Lax or Strict cookie is never sent and the
  // app's login would not stick. The live port refuses cross-site browser requests itself (liveRequestAllowed).
  const out = crossSitePage
    ? `${kept.replace(/;\s*(samesite=[^;]*|secure)\s*(?=;|$)/gi, "")}; SameSite=None; Secure`
    : kept;
  if (!pathPrefix) return out;
  return out.replace(/(;\s*path=)(\/[^;]*)/gi, (m, attr: string, path: string) =>
    path === "/" ? m : `${attr}${pathPrefix}${path}`,
  );
}

/**
 * The app's CSP, changed for the pane: its own `frame-ancestors` gives way to vc's app origins, and
 * where `script-src` (or `default-src`) would refuse the runtime, its nonce and the live origin are added.
 * An explicit `connect-src` without `'self'` gets it, since the app's routed calls go to the live origin.
 * Nothing else is loosened.
 */
function rewriteScriptDirective(d: string, nonce: string): string {
  if (/(^|\s)'none'(\s|$)/i.test(d)) return d.replace(/'none'/i, `'self' 'nonce-${nonce}'`);
  if (/'nonce-|'sha(256|384|512)-|'strict-dynamic'/i.test(d)) return `${d} 'nonce-${nonce}'`;
  return /(^|\s)'self'(\s|$)/i.test(d) ? d : `${d} 'self'`;
}

function rewriteConnectDirective(d: string): string {
  if (/(^|\s)'none'(\s|$)/i.test(d)) return d.replace(/'none'/i, "'self'");
  return /(^|\s)('self'|\*)(\s|$)/i.test(d) ? d : `${d} 'self'`;
}

export function rewriteCsp(csp: string, appOrigins: string[], nonce: string): string {
  const directives = csp
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => !/^frame-ancestors\b/i.test(d));
  const has = (name: string) => directives.findIndex((d) => d.toLowerCase().split(/\s+/)[0] === name);
  const idx =
    has("script-src-elem") >= 0
      ? has("script-src-elem")
      : has("script-src") >= 0
        ? has("script-src")
        : has("default-src");
  const scriptDir = idx >= 0 ? directives[idx] : undefined;
  if (scriptDir !== undefined) directives[idx] = rewriteScriptDirective(scriptDir, nonce);
  const connect = has("connect-src");
  const connectDir = connect >= 0 ? directives[connect] : undefined;
  if (connectDir !== undefined) directives[connect] = rewriteConnectDirective(connectDir);
  directives.push(`frame-ancestors ${appOrigins.join(" ")}`);
  return directives.join("; ");
}

/**
 * Adds the live runtime as the last script of `<head>` (else first in the document). `appOrigin`, the
 * app's real origin, tells the runtime which absolute URLs are the app's own.
 */
export function injectRuntime(html: string, nonce: string, appOrigin?: string): string {
  const app = appOrigin ? ` data-app-origin="${escapeHtml(appOrigin)}"` : "";
  const tag = `<script src="${LIVE_RUNTIME_PATH}" nonce="${nonce}" data-vc-live${app}></script>`;
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${tag}</head>`);
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, (m) => `${tag}${m}`);
  return tag + html;
}

const DROPPED_DOWNSTREAM = new Set(["x-frame-options", "content-security-policy-report-only"]);
const LENGTH_HEADERS = new Set(["content-length", "content-encoding", "etag"]);

/**
 * Response headers for the pane: X-Frame-Options gone, the CSP rewritten, cookies kept on this host
 * (a routed origin's under its route, `cookiePath`, and scoped to this proxy with `cookiePrefix`).
 */
export function downstreamHeaders(
  headers: IncomingHttpHeaders,
  opts: {
    appOrigins: string[];
    nonce: string;
    dropLength: boolean;
    cookiePath?: string;
    crossSitePage?: boolean;
    cookiePrefix?: string;
  },
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || HOP.has(k) || DROPPED_DOWNSTREAM.has(k)) continue;
    if (opts.dropLength && LENGTH_HEADERS.has(k)) continue;
    const list = Array.isArray(v) ? v : [v];
    if (k === "content-security-policy") out[k] = list.map((c) => rewriteCsp(c, opts.appOrigins, opts.nonce));
    else if (k === "set-cookie")
      out[k] = list.map((c) => rewriteSetCookie(c, opts.cookiePath, opts.crossSitePage, opts.cookiePrefix));
    else out[k] = v;
  }
  if (!out["content-security-policy"]) out["content-security-policy"] = `frame-ancestors ${opts.appOrigins.join(" ")}`;
  return out;
}

function decode(body: Buffer, encoding: string | undefined): Buffer {
  const e = (encoding ?? "").trim().toLowerCase();
  if (!e || e === "identity") return body;
  if (e === "gzip" || e === "x-gzip") return gunzipSync(body);
  if (e === "deflate") return inflateSync(body);
  if (e === "br") return brotliDecompressSync(body);
  throw new Error(`unknown content-encoding ${e}`);
}

const page = (title: string, text: string) =>
  `<!DOCTYPE html><meta charset="utf-8"><title>${title}</title><body style="font:14px system-ui,sans-serif;padding:24px;color:#1d1d1f"><h3 style="margin:0 0 8px">${title}</h3><p>${text}</p>`;

export type LiveProxyOptions = {
  /** The live runtime (dist/runtime/live.js); throws when the build is missing. */
  runtimeJs: () => string;
  /** vc's app origins: the only ones that may frame the live port. */
  appOrigins: () => string[];
  /** vc's own ports (app, screens): never forwarded to, whatever the target says. */
  reservedPorts: () => number[];
  /** Run by Klådler: the key its window's frame loads carry (liveRequestAllowed). */
  kladlerKey?: string;
};

/** Asks once per origin whether the app in the pane may reach that other local server; true allows it. */
export type RouteGate = (origin: URL) => Promise<boolean>;

/**
 * The live port: a loopback listener that serves the one app the user approved, so the Live pane can
 * frame it. It forwards HTTP and WebSocket requests to that origin, strips X-Frame-Options and the
 * app's `frame-ancestors` (vc's app origins take their place), and adds the live runtime to every page.
 * Under ROUTE_PREFIX it also forwards the app's calls to other local servers (its API), each origin
 * only once the route gate allows it. With no target, or for vc's own ports, it forwards nothing.
 */
export class LiveProxy {
  readonly server: Server;
  /** Per-proxy cookie name prefix isolating cookies across loopback ports in a shared browser session. */
  readonly cookiePrefix = `__vc_${randomBytes(6).toString("hex")}_`;
  private port = 0;
  private target: URL | null = null;
  private routeGate: RouteGate | null = null;

  constructor(private opts: LiveProxyOptions) {
    this.server = createServer((req, res) =>
      this.onRequest(req, res).catch((e: Error) => {
        if (res.headersSent || res.destroyed) return void res.destroy();
        req.resume();
        try {
          this.reply(res, 502, "vc could not forward this", escapeHtml(e.message));
        } catch {
          res.destroy();
        }
      }),
    );
    this.server.on("upgrade", (req, socket: Duplex, head) =>
      this.onUpgrade(req, socket, head).catch(() => socket.destroy()),
    );
  }

  async listen(): Promise<number> {
    this.port = await new Promise<number>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, LIVE_HOST, () => resolve((this.server.address() as AddressInfo).port));
    });
    return this.port;
  }

  get livePort(): number {
    return this.port;
  }

  get origin(): string {
    return `http://${LIVE_HOST}:${this.port}`;
  }

  /** The approved app origin it forwards to, or null. */
  get targetOrigin(): string | null {
    return this.target?.origin ?? null;
  }

  /** Points the live port at `url`'s origin (already checked and approved), or at nothing. */
  setTarget(url: URL | null): void {
    this.target = url ? new URL(url.origin) : null;
  }

  /** Who decides on routed origins; without one, nothing is routed. */
  setRouteGate(gate: RouteGate | null): void {
    this.routeGate = gate;
  }

  /** The URL that frames `url` (on the target origin) through the live port. */
  frameUrl(url: URL): string {
    return `${this.origin}${url.pathname}${url.search}${url.hash}`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections?.();
    if (this.server.listening) await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private isReserved(u: URL): boolean {
    return [...this.opts.reservedPorts(), this.port].includes(portOf(u));
  }

  /** The target, unless it is one of vc's own ports (checked on every request, not only when set). */
  private forwardTo(): URL | null {
    const t = this.target;
    return t && !this.isReserved(t) ? t : null;
  }

  /**
   * Where a request on the live port goes: the app, or for a routed path the other server and the path
   * there. `refused` says why it goes nowhere. A routed origin waits for the gate (an approval card).
   */
  private async destination(
    rawUrl: string,
  ): Promise<{ to: URL; path: string; routed: URL | null } | { refused: [number, string, string] }> {
    const target = this.forwardTo();
    if (!target)
      return { refused: [503, "No app open", "vc forwards this port only to the app you opened in the Live pane."] };
    if (!pathnameOf(rawUrl).startsWith(ROUTE_PREFIX)) return { to: target, path: rawUrl, routed: null };
    const route = parseRoute(rawUrl);
    if (!route) return { refused: [404, "Not found", "That is not a route vc knows."] };
    if (this.isReserved(route.origin)) return { refused: [403, "Not allowed", "vc never forwards to its own ports."] };
    if (loopbackKey(route.origin) === loopbackKey(target)) return { to: target, path: route.path, routed: null };
    const allowed = this.routeGate ? await this.routeGate(route.origin).catch(() => false) : false;
    if (!allowed)
      return {
        refused: [
          403,
          "Not allowed",
          `The app in the Live pane may not call ${escapeHtml(route.origin.origin)} through vc: it was not allowed.`,
        ],
      };
    // The app may have changed while the card was open.
    if (this.forwardTo()?.origin !== target.origin)
      return { refused: [503, "No app open", "The app in the Live pane changed."] };
    return { to: route.origin, path: route.path, routed: route.origin };
  }

  private reply(res: ServerResponse, status: number, title: string, text: string): void {
    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors ${this.opts.appOrigins().join(" ")}`,
    });
    res.end(page(title, text));
  }

  private serveLiveAsset(req: IncomingMessage, res: ServerResponse, path: string): void {
    if (path !== LIVE_RUNTIME_PATH || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    let js: string;
    try {
      js = this.opts.runtimeJs();
    } catch {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("dist/runtime is missing: run `npm run build`.");
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    res.end(js);
  }

  private async onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!liveRequestAllowed(req.headers, this.port, this.opts.kladlerKey, this.opts.appOrigins())) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }
    const path = pathnameOf(req.url ?? "/");
    if (path.startsWith(LIVE_PREFIX) && !path.startsWith(ROUTE_PREFIX)) {
      this.serveLiveAsset(req, res, path);
      return;
    }
    const dest = await this.destination(req.url ?? "/");
    // The browser went away while a route card was open: nothing to forward.
    if (res.destroyed) return;
    if ("refused" in dest) {
      req.resume();
      this.reply(res, ...dest.refused);
      return;
    }
    const target = this.forwardTo();
    if (!target) {
      req.resume();
      this.reply(res, 503, "No app open", "The app in the Live pane changed.");
      return;
    }
    const { to, routed } = dest;
    const send = to.protocol === "https:" ? httpsRequest : httpRequest;
    const up = send(
      {
        protocol: to.protocol,
        hostname: to.hostname === "[::1]" ? "::1" : to.hostname,
        port: portOf(to),
        method: req.method,
        path: dest.path,
        headers: upstreamHeaders(req.headers, to, this.origin, target.origin, this.cookiePrefix),
        // A dev server on this machine with its own certificate.
        ...(to.protocol === "https:" ? { rejectUnauthorized: false } : {}),
      },
      (upRes) => this.onResponse(req, res, upRes, target, routed),
    );
    up.on("error", (e) => {
      if (res.destroyed) return;
      if (!res.headersSent) {
        this.reply(
          res,
          502,
          routed ? "The server did not answer" : "The app did not answer",
          `${escapeHtml(to.origin)}: ${escapeHtml(e.message)}. Is ${routed ? "it" : "its dev server"} running?`,
        );
      } else {
        res.destroy();
      }
    });
    // The browser went away (a reload, a closed event stream) before the answer was through: close the
    // upstream request too, so a stream or long poll does not stay open per reload.
    res.on("close", () => {
      if (!res.writableFinished) up.destroy();
    });
    req.pipe(up);
  }

  private onResponse(
    req: IncomingMessage,
    res: ServerResponse,
    upRes: IncomingMessage,
    target: URL,
    routed: URL | null,
  ): void {
    upRes.on("error", () => res.destroy());
    res.on("close", () => {
      if (!res.writableFinished) upRes.destroy();
    });
    const status = upRes.statusCode ?? 502;
    const nonce = randomBytes(16).toString("base64");
    const appOrigins = this.opts.appOrigins();
    const crossSitePage = this.opts.kladlerKey !== undefined;
    const cookiePath = routed ? routePath(routed).replace(/\/$/, "") : undefined;
    const cookiePrefix = this.cookiePrefix;
    const location = upRes.headers.location;
    if (location !== undefined) {
      const to = rewriteLocation(location, target, this.origin, routed ?? undefined);
      if (to === null) {
        upRes.resume();
        this.reply(
          res,
          502,
          "Redirect refused",
          `${escapeHtml((routed ?? target).origin)} redirected to ${escapeHtml(location)}. vc only shows the origin you approved.`,
        );
        return;
      }
      upRes.headers.location = to;
    }
    const type = String(upRes.headers["content-type"] ?? "");
    const dest = req.headers["sec-fetch-dest"];
    // A routed server's page is passed through as is: the runtime goes only into the app's own pages.
    const isPage =
      !routed &&
      /^text\/html\b/i.test(type) &&
      req.method !== "HEAD" &&
      (dest === undefined || dest === "document" || dest === "iframe");
    const length = Number(upRes.headers["content-length"] ?? 0);
    if (!isPage || length > LIVE_HTML_MAX) {
      res.writeHead(
        status,
        downstreamHeaders(upRes.headers, {
          appOrigins,
          nonce,
          dropLength: false,
          crossSitePage,
          cookiePrefix,
          ...(cookiePath ? { cookiePath } : {}),
        }),
      );
      upRes.pipe(res);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let passed = false;
    upRes.on("data", (c: Buffer) => {
      if (passed) return;
      size += c.length;
      chunks.push(c);
      if (size > LIVE_HTML_MAX) {
        // Too big to rewrite: send what came so far and the rest as is.
        passed = true;
        res.writeHead(
          status,
          downstreamHeaders(upRes.headers, { appOrigins, nonce, dropLength: false, crossSitePage, cookiePrefix }),
        );
        res.write(Buffer.concat(chunks));
        upRes.pipe(res);
      }
    });
    upRes.on("end", () => {
      if (passed) return;
      let body: Buffer;
      try {
        body = Buffer.from(
          injectRuntime(
            decode(Buffer.concat(chunks), upRes.headers["content-encoding"] as string | undefined).toString("utf8"),
            nonce,
            target.origin,
          ),
          "utf8",
        );
      } catch (e) {
        this.reply(res, 502, "The page could not be read", escapeHtml((e as Error).message));
        return;
      }
      res.writeHead(status, {
        ...downstreamHeaders(upRes.headers, { appOrigins, nonce, dropLength: true, crossSitePage, cookiePrefix }),
        "content-length": String(body.length),
      });
      res.end(body);
    });
  }

  /**
   * WebSocket (a dev server's reload channel, or a routed server's socket such as SignalR): the same
   * checks, then the two sockets piped together.
   */
  private async onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    // Node's server drops its own error listener on upgrade; a browser reset while a route card waits
    // would otherwise be an uncaught exception that shuts vc down.
    socket.on("error", () => socket.destroy());
    const refuse = (status: string) => {
      if (socket.destroyed) return;
      socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (!liveRequestAllowed(req.headers, this.port, this.opts.kladlerKey)) {
      refuse("403 Forbidden");
      return;
    }
    const path = pathnameOf(req.url ?? "/");
    if (path.startsWith(LIVE_PREFIX) && !path.startsWith(ROUTE_PREFIX)) {
      refuse("404 Not Found");
      return;
    }
    const dest = await this.destination(req.url ?? "/");
    if (socket.destroyed) return;
    if ("refused" in dest) {
      refuse(dest.refused[0] === 503 ? "404 Not Found" : `${dest.refused[0]} ${dest.refused[1]}`);
      return;
    }
    const target = this.forwardTo();
    if (!target) {
      refuse("404 Not Found");
      return;
    }
    const { to, routed } = dest;
    const headers = upstreamHeaders(req.headers, to, this.origin, target.origin, this.cookiePrefix);
    delete headers["accept-encoding"];
    headers.connection = "Upgrade";
    headers.upgrade = String(req.headers.upgrade ?? "websocket");
    const send = to.protocol === "https:" ? httpsRequest : httpRequest;
    const up = send({
      protocol: to.protocol,
      hostname: to.hostname === "[::1]" ? "::1" : to.hostname,
      port: portOf(to),
      method: "GET",
      path: dest.path,
      headers,
      ...(to.protocol === "https:" ? { rejectUnauthorized: false } : {}),
    });
    // The browser went away before the upstream answered: drop the upstream request too.
    const drop = () => up.destroy();
    socket.once("close", drop);
    up.on("upgrade", (upRes, upSocket: Socket, upHead) => {
      socket.off("close", drop);
      if (socket.destroyed) {
        upSocket.destroy();
        return;
      }
      const crossSitePage = this.opts.kladlerKey !== undefined;
      const cookiePath = routed ? routePath(routed).replace(/\/$/, "") : undefined;
      socket.write(this.formatUpgradeResponse(upRes, cookiePath, crossSitePage));
      if (upHead.length) socket.write(upHead);
      if (head.length) upSocket.write(head);
      upSocket.pipe(socket).pipe(upSocket);
      const end = () => {
        upSocket.destroy();
        socket.destroy();
      };
      upSocket.on("error", end);
      socket.on("error", end);
      upSocket.on("close", end);
      socket.on("close", end);
    });
    up.on("response", (upRes) => {
      // The server refused the upgrade: pass its status on and close.
      upRes.resume();
      refuse(`${upRes.statusCode ?? 502} ${upRes.statusMessage ?? "Bad Gateway"}`);
    });
    up.on("error", () => refuse("502 Bad Gateway"));
    up.end();
  }

  private formatUpgradeResponse(
    upRes: IncomingMessage,
    cookiePath: string | undefined,
    crossSitePage: boolean,
  ): string {
    const lines = [`HTTP/1.1 ${upRes.statusCode ?? 101} ${upRes.statusMessage ?? "Switching Protocols"}`];
    for (let i = 0; i < upRes.rawHeaders.length; i += 2) {
      const name = upRes.rawHeaders[i];
      const value = upRes.rawHeaders[i + 1];
      if (name === undefined || value === undefined) continue;
      const out =
        name.toLowerCase() === "set-cookie"
          ? rewriteSetCookie(value, cookiePath, crossSitePage, this.cookiePrefix)
          : value;
      lines.push(`${name}: ${out}`);
    }
    return `${lines.join("\r\n")}\r\n\r\n`;
  }
}
