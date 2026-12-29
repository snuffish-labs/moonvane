// The app pane's way to the network. No name or address resolves in MoonVane (NO_NETWORK, decision 0095), so the pane's
// session goes through this proxy instead, which main runs. It asks for a password that only main has: whatever else
// runs in the app, or on the computer, gets nothing through it. No Electron import, so tests use real sockets.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, request, type ServerResponse } from "node:http";
import { type AddressInfo, connect } from "node:net";
import type { Duplex } from "node:stream";
import { isLocalHost } from "./local-host.js";

/**
 * The one name that resolves in the app, to this computer. A name nobody can guess, since it would lead a page of the
 * window's own to any port here.
 */
export const PROXY_HOST = `pane-${randomBytes(16).toString("hex")}`;
/** The proxy's own answer when it reaches nothing: a status no server uses, to tell it from a server's 502. */
export const NOTHING_ANSWERS = 599;
const USER = "moonvane";

/** Where to connect for a URL's host. Not every system knows `app.localhost`, and a socket takes `::1` bare. */
const dialed = (hostname: string) =>
  hostname === "[::1]" ? "::1" : isLocalHost(hostname) && /localhost$/i.test(hostname) ? "localhost" : hostname;

/** Headers about the pane's own connection to the proxy, which end here. */
const HOP = new Set(["proxy-authorization", "proxy-connection"]);

const headersOf = ({ rawHeaders }: IncomingMessage): string[] => {
  const kept: string[] = [];
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    const [name, value] = [rawHeaders[i] ?? "", rawHeaders[i + 1] ?? ""];
    if (!HOP.has(name.toLowerCase())) kept.push(name, value);
  }
  return kept;
};

export class PaneProxy {
  readonly user = USER;
  readonly password = randomBytes(32).toString("hex");
  private readonly expected = Buffer.from(`Basic ${Buffer.from(`${USER}:${this.password}`).toString("base64")}`);
  private readonly server = createServer((req, res) => this.pass(req, res)).on("connect", (req, socket, head) =>
    this.tunnel(req, socket, head),
  );
  private readonly open = new Set<Duplex>();

  constructor() {
    this.server.on("connection", (socket) => {
      this.open.add(socket);
      socket.once("close", () => this.open.delete(socket));
    });
  }

  /** Starts it, and gives the port it listens on. */
  start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => resolve((this.server.address() as AddressInfo).port));
    });
  }

  stop(): void {
    this.server.close();
    for (const socket of this.open) socket.destroy();
  }

  private knows(req: IncomingMessage): boolean {
    const said = Buffer.from(req.headers["proxy-authorization"] ?? "");
    return said.length === this.expected.length && timingSafeEqual(said, this.expected);
  }

  /** A plain http request, with its whole address on its first line. */
  private pass(req: IncomingMessage, res: ServerResponse): void {
    if (!this.knows(req)) {
      res.writeHead(407, { "Proxy-Authenticate": 'Basic realm="MoonVane"' }).end();
      return;
    }
    const url = URL.parse(req.url ?? "");
    if (url?.protocol !== "http:") {
      res.writeHead(400).end();
      return;
    }
    const onward = request(
      {
        host: dialed(url.hostname),
        port: url.port || 80,
        path: url.pathname + url.search,
        method: req.method,
        headers: headersOf(req),
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.rawHeaders);
        answer.pipe(res);
        // Cut off halfway: the pane then sees a broken page, not one that ended early.
        answer.on("error", () => res.destroy());
      },
    );
    onward.on("error", (err) => {
      if (res.headersSent) res.destroy();
      else
        res
          .writeHead(NOTHING_ANSWERS, { "Content-Type": "text/plain; charset=utf-8" })
          .end(`Nothing answers at ${url.host}. (${err.message})`);
    });
    res.on("close", () => onward.destroy());
    req.pipe(onward);
  }

  /** https and WebSockets: bytes both ways. */
  private tunnel(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on("error", () => socket.destroy());
    if (!this.knows(req)) {
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="MoonVane"\r\n\r\n');
      return;
    }
    const url = URL.parse(`http://${req.url}`);
    // CONNECT always names a port, though URL leaves 80 out.
    if (!url) {
      socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      return;
    }
    let connected = false;
    const onward = connect({ host: dialed(url.hostname), port: Number(url.port) || 80 }, () => {
      connected = true;
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) onward.write(head);
      onward.pipe(socket);
      socket.pipe(onward);
    });
    onward.on("error", () => (connected ? socket.destroy() : socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n")));
    socket.on("close", () => onward.destroy());
  }
}
