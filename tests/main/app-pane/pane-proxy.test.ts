import { createServer, request, type Server } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isLocalHost } from "../../../src/main/app-pane/local-host.js";
import { PaneProxy } from "../../../src/main/app-pane/pane-proxy.js";

const proxy = new PaneProxy();
const auth = `Basic ${Buffer.from(`${proxy.user}:${proxy.password}`).toString("base64")}`;
let port = 0;
let app: Server;
let appPort = 0;
const seen: (string | undefined)[] = [];

beforeAll(async () => {
  port = await proxy.start();
  app = createServer((req, res) => {
    seen.push(req.headers["proxy-authorization"]);
    res
      .writeHead(200, ["Set-Cookie", "a=1", "Set-Cookie", "b=2"])
      .end(`${req.method} ${req.url} for ${req.headers.host}`);
  });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  appPort = (app.address() as AddressInfo).port;
});

afterAll(() => {
  proxy.stop();
  app.close();
});

const get = (url: string, headers: Record<string, string>) =>
  new Promise<{ status: number | undefined; cookies: string[] | undefined; body: string }>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path: url, headers: { Host: new URL(url).host, ...headers } }, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => resolve({ status: res.statusCode, cookies: res.headers["set-cookie"], body }));
    })
      .on("error", reject)
      .end();
  });

/** What comes back through a tunnel to the app. */
const tunnelled = (headers: string) =>
  new Promise<string>((resolve) => {
    let said = "";
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(`CONNECT localhost:${appPort} HTTP/1.1\r\nHost: localhost:${appPort}\r\n${headers}\r\n`),
    );
    socket.on("data", (chunk) => {
      said += chunk;
      if (said.endsWith("Established\r\n\r\n")) {
        socket.write("GET /deep HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
      }
    });
    socket.on("close", () => resolve(said));
  });

it("passes a request on to a server on this computer, without the password", async () => {
  const answer = await get(`http://app.localhost:${appPort}/list?page=2`, { "Proxy-Authorization": auth });
  expect(answer).toEqual({
    status: 200,
    cookies: ["a=1", "b=2"],
    body: `GET /list?page=2 for app.localhost:${appPort}`,
  });
  expect(seen).toEqual([undefined]);
  expect(await tunnelled(`Proxy-Authorization: ${auth}\r\n`)).toContain("GET /deep for localhost");
});

it("does nothing for a caller without the password", async () => {
  seen.length = 0;
  const url = `http://localhost:${appPort}/`;
  expect((await get(url, {})).status).toBe(407);
  expect((await get(url, { "Proxy-Authorization": `${auth.slice(0, -2)}xx` })).status).toBe(407);
  expect(await tunnelled("")).toMatch(/^HTTP\/1\.1 407/);
  expect(seen).toEqual([]);
});

it("says that nothing answers, in place of leaving the page to wait", async () => {
  const answer = await get("http://127.0.0.1:9/", { "Proxy-Authorization": auth });
  expect(answer).toMatchObject({ status: 599, body: expect.stringContaining("Nothing answers at 127.0.0.1:9.") });
});

it("counts only this computer's own names as local", () => {
  for (const host of ["localhost", "app.localhost", "127.0.0.1", "127.1.2.3", "[::1]", "::1"])
    expect(isLocalHost(host)).toBe(true);
  for (const host of ["example.com", "localhost.example.com", "127.0.0.1.example.com", "192.168.1.4", "notlocalhost"]) {
    expect(isLocalHost(host)).toBe(false);
  }
});
