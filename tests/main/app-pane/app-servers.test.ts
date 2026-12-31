import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { type AddressInfo, connect, createServer, Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { AppServers } from "../../../src/main/app-pane/app-servers.js";

const PATH = process.env.PATH ?? "";
const made: AppServers[] = [];
afterEach(() => Promise.all(made.splice(0).map((servers) => servers.stopAll())));

const appServers = (path = () => Promise.resolve(PATH)) => {
  const servers = new AppServers(() => {}, path);
  made.push(servers);
  return servers;
};

/** Answers on PORT, says so in colour, and starts a child that answers on the port in CHILD. */
const SERVER = `
const http = require("node:http");
const listen = (port) => http.createServer((_, res) => res.end("hello")).listen(port, "127.0.0.1");
if (process.argv[2] === "child") listen(process.env.CHILD);
else {
  if (process.env.CHILD) require("node:child_process").spawn(process.execPath, [__filename, "child"]);
  listen(process.env.PORT).on("listening", () => console.log("\\u001b[32mready\\u001b[0m " + process.argv.slice(2).join(" ")));
}
`;

function project(configurations: unknown[]): string {
  const dir = mkdtempSync(join(tmpdir(), "app-servers-"));
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, ".claude", "launch.json"), JSON.stringify({ configurations }));
  writeFileSync(join(dir, "server.js"), SERVER);
  return dir;
}

/** Something else on a port of its own. */
async function taken(): Promise<number> {
  const other = createServer((socket) => socket.end());
  await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
  other.unref();
  return (other.address() as AddressInfo).port;
}

async function free(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const isOpen = (port: number) =>
  new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.destroy();
      resolve(true);
    }).once("error", () => resolve(false));
  });

const stateOf = async (servers: AppServers, dir: string) => (await servers.list("s1", dir)).list[0];

it("starts a server, says when its page answers, and stops it with what it started", async () => {
  const [port, child] = [await free(), await free()];
  const dir = project([{ name: "web", program: "server.js", port, env: { CHILD: String(child) } }]);
  const servers = appServers();
  expect(await stateOf(servers, dir)).toEqual({
    name: "web",
    command: `CHILD=${child} node server.js`,
    address: `http://localhost:${port}`,
    state: "off",
    why: null,
  });
  await servers.start("s1", dir, "web");
  await expect.poll(async () => (await stateOf(servers, dir))?.state).toBe("running");
  await expect.poll(() => servers.output("s1", "web")).toBe("ready \n");
  await expect.poll(() => isOpen(child)).toBe(true);
  // Another session's is its own.
  expect((await servers.list("s2", dir)).list[0]?.state).toBe("off");

  await servers.stop("s1", "web");
  expect(await stateOf(servers, dir)).toMatchObject({ state: "off" });
  await expect.poll(() => isOpen(port)).toBe(false);
  await expect.poll(() => isOpen(child)).toBe(false);
});

const PORT_IN_ARGS = (port: number) => ({
  ...{ name: "web", runtimeExecutable: "node", runtimeArgs: ["server.js", "--port", String(port)], port },
});

it("starts it on a free port when its own is taken, also in its arguments and over the file's PORT", async () => {
  const port = await taken();
  const dir = project([{ ...PORT_IN_ARGS(port), env: { PORT: String(port) } }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  await expect.poll(async () => (await stateOf(servers, dir))?.state).toBe("running");
  const moved = Number(new URL((await stateOf(servers, dir))?.address ?? "").port);
  expect(moved).not.toBe(port);
  await expect.poll(() => servers.output("s1", "web")).toBe(`ready --port ${moved}\n`);
});

it("gives two sessions that start at once a port each", async () => {
  const dir = project([PORT_IN_ARGS(await free())]);
  const servers = appServers();
  await Promise.all([servers.start("s1", dir, "web"), servers.start("s2", dir, "web")]);
  const [one, two] = await Promise.all(["s1", "s2"].map(async (id) => (await servers.list(id, dir)).list[0]?.address));
  expect(one).not.toBe(two);
});

it("asks for another port when the system offers one that a server was given and doesn't use yet", async () => {
  const port = await free();
  const dir = project([PORT_IN_ARGS(port)]);
  const servers = appServers();
  const offered = vi.spyOn(Server.prototype, "address");
  offered.mockReturnValueOnce({ port, address: "127.0.0.1", family: "IPv4" });
  await Promise.all([servers.start("s1", dir, "web"), servers.start("s2", dir, "web")]);
  expect(offered).toHaveBeenCalled();
  offered.mockRestore();
  const [one, two] = await Promise.all(["s1", "s2"].map(async (id) => (await servers.list(id, dir)).list[0]?.address));
  expect(one).not.toBe(two);
});

it.each([
  ["a script that may not read PORT", { runtimeExecutable: "npm", runtimeArgs: ["run", "dev"] }],
  ["a port it can't change in the arguments", { runtimeExecutable: "node", runtimeArgs: ["server.js", "PORT"] }],
  ["a server that needs its own", { program: "server.js", autoPort: false }],
])("leaves it stopped, and says why, when its port is taken: %s", async (_what, how) => {
  const port = await taken();
  const text = JSON.stringify({ name: "web", port, ...how }).replace('"PORT"', `"${port}"`);
  await expect(appServers().start("s1", project([JSON.parse(text)]), "web")).rejects.toThrow(`Port ${port} is in use`);
});

it("starts nothing once its session is archived or MoonVane quits, also when it was about to", async () => {
  const dir = project([{ name: "web", program: "server.js", port: await free() }]);
  let say = (_path: string) => {};
  const path = new Promise<string>((resolve) => {
    say = resolve;
  });
  const servers = appServers(() => path);
  const starting = [servers.start("s1", dir, "web"), servers.start("s2", dir, "web")];
  expect(servers.sessions()).toEqual(["s1", "s2"]);
  await servers.stopSession("s1");
  await servers.stopAll();
  say(PATH);
  await Promise.all(starting);
  await servers.start("s1", dir, "web");
  for (const id of ["s1", "s2"]) expect((await servers.list(id, dir)).list[0]?.state).toBe("off");
});

it("starts it again after a stop that takes a while", async () => {
  const slow = `process.on("SIGTERM", () => setTimeout(() => process.exit(), 300)); require("./server.js")`;
  const dir = project([{ name: "web", runtimeExecutable: "node", runtimeArgs: ["-e", slow], port: await free() }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  await expect.poll(async () => (await stateOf(servers, dir))?.state).toBe("running");
  await Promise.all([servers.stop("s1", "web"), servers.start("s1", dir, "web")]);
  await expect.poll(async () => (await stateOf(servers, dir))?.state).toBe("running");
});

it("ends what a server that ended by itself left running", async () => {
  const child = await free();
  const leaves = `require("node:child_process").spawn("node", ["server.js", "child"], { stdio: "ignore" }).unref(); setTimeout(() => process.exit(1), 500)`;
  const dir = project([
    ...[{ name: "web", runtimeExecutable: "node", runtimeArgs: ["-e", leaves], env: { CHILD: String(child) } }],
  ]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  await expect.poll(() => isOpen(child)).toBe(true);
  await expect.poll(async () => (await stateOf(servers, dir))?.state).toBe("ended");
  await expect.poll(() => isOpen(child), { timeout: 5_000 }).toBe(false);
});

it("starts only the command that was allowed, with its folder and what it is given", async () => {
  const port = await free();
  const run = { name: "web", program: "../server.js", cwd: "web", env: { MODE: "test" }, port };
  const dir = project([run]);
  mkdirSync(join(dir, "web"));
  const servers = appServers();
  const command = "cd web && MODE=test node ../server.js";
  expect(await stateOf(servers, dir)).toMatchObject({ command });
  await expect(servers.start("s1", dir, "web", "node ../server.js")).rejects.toThrow(`is: ${command}`);
  expect(await stateOf(servers, dir)).toMatchObject({ state: "off" });
  await servers.start("s1", dir, "web", command);
  expect(await servers.answered("s1", "web")).toBe(`http://localhost:${port}`);
});

it("has a second start wait for the first, and says whether it started anything", async () => {
  const dir = project([{ name: "web", program: "server.js", port: await free() }]);
  const servers = appServers();
  expect(await servers.stop("s1", "web")).toBe(false);
  await Promise.all([servers.start("s1", dir, "web"), servers.start("s1", dir, "web")]);
  expect(await servers.answered("s1", "web")).not.toBeNull();
  expect(await servers.start("s1", dir, "web")).toBe(false);
  expect(await servers.stop("s1", "web")).toBe(true);
});

it("says how a server ended by itself, and that a command isn't there", async () => {
  const port = await free();
  const dir = project([{ name: "web", runtimeExecutable: "node", runtimeArgs: ["-e", "process.exit(3)"], port }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  await expect.poll(async () => (await stateOf(servers, dir))?.why).toBe("It ended with exit code 3.");
  const gone = project([{ name: "web", runtimeExecutable: "no-such-command", port }]);
  await servers.start("s2", gone, "web");
  await expect.poll(async () => (await servers.list("s2", gone)).list[0]?.why).toContain("ENOENT");
});

it("starts it without your shell's PATH when that can't be read, and says so", async () => {
  const dir = project([{ name: "web", program: "server.js", port: await free() }]);
  const servers = appServers(() => Promise.reject(new Error("zsh didn't say its PATH")));
  await servers.start("s1", dir, "web");
  expect(servers.output("s1", "web")).toContain("zsh didn't say its PATH");
});

it("names no servers in a folder without the file", async () => {
  expect(await appServers().list("s1", mkdtempSync(join(tmpdir(), "app-servers-")))).toEqual({ list: [], wrong: null });
});

it("still lists what runs when the file can't be read, or no longer names it", async () => {
  const dir = project([{ name: "web", program: "server.js", port: await free() }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  const file = join(dir, ".claude", "launch.json");
  writeFileSync(file, "{ half");
  const broken = await servers.list("s1", dir);
  expect(broken.wrong).toContain("launch.json");
  expect(broken.list).toMatchObject([{ name: "web", command: "node server.js" }]);
  writeFileSync(file, JSON.stringify({ configurations: [] }));
  expect((await servers.list("s1", dir)).list).toMatchObject([{ name: "web" }]);
  await servers.stop("s1", "web");
  expect(await servers.list("s1", dir)).toEqual({ list: [], wrong: null });
});

it("says where a server answers once it does, and nothing when it is stopped first", async () => {
  const port = await free();
  const dir = project([{ name: "web", program: "server.js", port }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  expect(await servers.answered("s1", "web")).toBe(`http://localhost:${port}`);
  await servers.stop("s1", "web");
  await servers.start("s1", dir, "web");
  const answer = servers.answered("s1", "web");
  await servers.stop("s1", "web");
  expect(await answer).toBeNull();
});

it("knows the process of each server while it runs, and whose session it is", async () => {
  const dir = project([{ name: "web", program: "server.js", port: await free() }]);
  const servers = appServers();
  await servers.start("s1", dir, "web");
  const [its] = servers.processes();
  expect(its).toMatchObject({ session: "s1" });
  expect(() => process.kill(its?.pid ?? 0, 0)).not.toThrow();
  await servers.stop("s1", "web");
  expect(servers.processes()).toEqual([]);
});
