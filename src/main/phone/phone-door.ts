// The one way in from a phone (decision 1651): an HTTP server on 127.0.0.1 that Tailscale Serve carries to your own
// devices. It lets a request through only with a paired phone's secret. No Electron import.

import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import { BEAT_MS, computerOf, PHONE_LIST, PHONE_PUSH, type PhoneAt, type PhoneShown } from "../../shared/phone.js";
import type { Refusal } from "./phone-sends.js";
import type { Phones } from "./phones.js";
import { pushToOf } from "./web-push.js";

const COOKIE = "__Host-moonvane-phone";
const YEAR_S = 365 * 86_400;
/** A pairing request is a code and a name. */
const MAX_PAIR_CHARS = 1024;
/** An answer or a message, as JSON: a character can take six there. */
const MAX_SENT_CHARS = 6 * MESSAGE_CHARS + 1024;

/** An address for notifications, with its keys. */
const MAX_PUSH_CHARS = 4096;

/** The page alone, which any of your devices may load: it holds nothing of yours until its phone is paired. */
const FILES: Record<string, string> = {
  "/": "phone.html",
  "/phone.webmanifest": "phone.webmanifest",
  "/phone-icon.png": "phone-icon.png",
  "/phone-push.js": "phone-push.js",
};
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const PAGE_CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; " +
  "form-action 'none'; frame-ancestors 'none'";

/** The built file a path names, or null, so nothing outside the build is ever served. */
function fileAt(webDist: string, path: string): { path: string; type: string } | null {
  const [, asset] = /^\/assets\/(\w[\w.-]*)$/.exec(path) ?? [];
  const name = Object.hasOwn(FILES, path) ? FILES[path] : asset && join("assets", asset);
  const type = name ? TYPES[extname(name)] : undefined;
  return name && type ? { path: join(webDist, name), type } : null;
}

const secretOf = (req: IncomingMessage): string | null => {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === COOKIE && value) return value;
  }
  return null;
};

function refuse(res: ServerResponse, status: number, why: string, extra?: Record<string, string>): void {
  res
    .writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra })
    .end(why);
}

/** The JSON a request sent, or null when it is none or over `max` characters. */
async function sentBy(req: IncomingMessage, max: number): Promise<unknown> {
  let body = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    body += String(chunk);
    if (body.length > max) return null;
  }
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

async function pairingOf(req: IncomingMessage): Promise<{ code: string; name: string } | null> {
  const data = await sentBy(req, MAX_PAIR_CHARS);
  return isObject(data) && typeof data.code === "string" && typeof data.name === "string"
    ? { code: data.code, name: data.name }
    : null;
}

export class PhoneDoor {
  private server: Server | null = null;
  /** The pages that follow, each with its phone's secret, what it has open and what it was last sent. */
  private following = new Map<ServerResponse, { secret: string; at: PhoneAt; sent: string }>();
  private beat: NodeJS.Timeout | null = null;

  constructor(
    private phones: Phones,
    private deps: {
      /** The host Tailscale Serve carries to the port, such as `studio-mac.example.ts.net`; null while there is none. */
      host: () => string | null;
      /** The folder of the built pages. */
      webDist: string;
      /** Whether a server serves this page, so the pairing screen names its command instead of Settings › Phone. */
      from?: "computer" | "server";
      /** What a page shows now that has `at` open. */
      shown: (at: PhoneAt) => Omit<PhoneShown, "computer">;
      /** What a phone may send, by its path: each does it, or says why not. */
      sends: Record<string, (sent: unknown) => Refusal | null>;
      /** The key a phone's browser needs to take notifications. */
      pushKey: () => Promise<string>;
      /** The sessions that pages have open changed. */
      onOpen: (sessions: ReadonlySet<string>) => void;
      onError: (err: unknown) => void;
    },
  ) {}

  /** Starts to listen, on this computer only or on a socket that is open already, and resolves with the port. */
  open(at: number | { fd: number }): Promise<number> {
    const server = createServer((req, res) => {
      this.take(req, res).catch((err: unknown) => {
        this.deps.onError(err);
        if (res.headersSent) res.destroy();
        else refuse(res, 500, "MoonVane couldn't answer. Its log says why.");
      });
    });
    this.server = server;
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(typeof at === "number" ? { port: at, host: "127.0.0.1" } : at, () => {
        server.off("error", reject);
        server.on("error", this.deps.onError);
        this.beat = setInterval(() => this.tell(true), BEAT_MS);
        const address = server.address();
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("The phone's port has no number"));
      });
    });
  }

  /** Stops listening and ends every open connection. */
  close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (this.beat) clearInterval(this.beat);
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  /** Sends each page that follows what it shows, when that changed or to `all`; a phone removed meanwhile is cut off. */
  tell(all = false): void {
    const host = this.deps.host();
    for (const [res, to] of this.following) {
      const phone = this.phones.holding(to.secret);
      if (!phone || host === null) {
        res.end();
        this.leave(res);
        continue;
      }
      const shown: PhoneShown = { computer: computerOf(host), ...this.deps.shown(to.at) };
      const data = `data: ${JSON.stringify(shown)}\n\n`;
      if (all || to.sent !== data) {
        to.sent = data;
        res.write(data);
        this.phones.seen(phone.id).catch(this.deps.onError);
      }
    }
  }

  private async take(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const host = this.deps.host();
    // Another site can point its own name at 127.0.0.1, and its page would then count as ours.
    if (host === null || req.headers.host !== host) return refuse(res, 421, "Not MoonVane's address.");
    const reads = req.method === "GET" || req.method === "HEAD";
    if (!reads && req.headers.origin !== `https://${host}`) return refuse(res, 403, "Not from MoonVane's page.");
    if (req.method === "POST" && req.url === "/pair") return this.pair(req, res);
    const { pathname: path, searchParams } = new URL(req.url ?? "/", `https://${host}`);
    const file = reads ? fileAt(this.deps.webDist, path) : null;
    if (file) return this.send(res, file);
    return this.answer(req, res, host, path, searchParams);
  }

  /** What only a paired phone gets. */
  private answer(
    req: IncomingMessage,
    res: ServerResponse,
    host: string,
    path: string,
    params: URLSearchParams,
  ): Promise<void> | void {
    // Never by Tailscale's headers: anything on this computer can ask the port directly and send them.
    const secret = secretOf(req);
    const phone = secret ? this.phones.holding(secret) : null;
    if (!phone)
      return refuse(
        res,
        401,
        "This phone isn't paired.",
        this.deps.from === "server" ? { "X-MoonVane-Server": "1" } : undefined,
      );
    this.phones.seen(phone.id).catch(this.deps.onError);
    if (path === PHONE_LIST && secret)
      return this.follow(res, secret, { session: params.get("session"), card: params.get("card") });
    if (path === PHONE_PUSH) return this.pushes(req, res, phone.id);
    if (req.method === "POST" && Object.hasOwn(this.deps.sends, path)) return this.receive(req, res, path);
    if (path !== "/api/computer") return refuse(res, 404, "MoonVane has nothing there.");
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ computer: computerOf(host) }));
  }

  private async receive(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const sent = await sentBy(req, MAX_SENT_CHARS);
    const refusal = this.deps.sends[path]?.(sent);
    if (refusal) return refuse(res, refusal.status, refusal.why);
    res.writeHead(204, { "Cache-Control": "no-store" }).end();
  }

  /** GET: the key to ask the browser for an address with. POST: that address. */
  private async pushes(req: IncomingMessage, res: ServerResponse, phone: string): Promise<void> {
    if (req.method !== "POST") {
      const key = await this.deps.pushKey();
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }).end(key);
      return;
    }
    const sent = await sentBy(req, MAX_PUSH_CHARS);
    const to = isObject(sent) ? pushToOf(sent.push) : null;
    if (!to) return refuse(res, 400, "MoonVane can only send notifications to an iPhone.");
    await this.phones.takePushes(phone, to);
    res.writeHead(204, { "Cache-Control": "no-store" }).end();
  }

  private follow(res: ServerResponse, secret: string, at: PhoneAt): void {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    this.following.set(res, { secret, at, sent: "" });
    res.on("close", () => this.leave(res));
    this.opened();
    this.tell();
  }

  private leave(res: ServerResponse): void {
    if (this.following.delete(res)) this.opened();
  }

  private opened(): void {
    this.deps.onOpen(new Set([...this.following.values()].flatMap(({ at }) => at.session ?? [])));
  }

  private async send(res: ServerResponse, file: { path: string; type: string }): Promise<void> {
    const body = await readFile(file.path).catch((err: unknown) => {
      if (isObject(err) && err.code === "ENOENT") return null;
      throw err;
    });
    if (!body) return refuse(res, 404, "MoonVane has nothing there.");
    const headers = { "Content-Type": file.type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" };
    res.writeHead(200, { ...headers, "Content-Security-Policy": PAGE_CSP, "Referrer-Policy": "no-referrer" }).end(body);
  }

  private async pair(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const asked = await pairingOf(req);
    if (!asked) return refuse(res, 400, "Not a pairing request.");
    const paired = await this.phones.pair(asked.code, asked.name);
    if (!paired) return refuse(res, 403, "That code doesn't work. Make a new one in MoonVane.");
    const cookie = `${COOKIE}=${paired.secret}; Path=/; Max-Age=${YEAR_S}; HttpOnly; Secure; SameSite=Strict`;
    res.writeHead(204, { "Set-Cookie": cookie, "Cache-Control": "no-store" }).end();
  }
}
