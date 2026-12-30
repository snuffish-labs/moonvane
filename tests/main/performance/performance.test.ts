import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, expect, it } from "vitest";
// Builds it, on a Mac.
import { MAC_PROCESSES } from "../../../scripts/mac-processes.ts";
import { type Known, Performance } from "../../../src/main/performance/performance.js";
import { processTable, programOf } from "../../../src/main/performance/process-table.js";
import type { Reading } from "../../../src/shared/performance.js";

/** Real processes, read as the system tells of them. */
const started: ChildProcess[] = [];
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

/** What a stand-in for Claude Code runs under itself: `work` in a process of its own. */
const WAITS = "setInterval(() => {}, 1000);";
const BUSY = "for (;;);";
async function claude(work: string): Promise<{ pid: number; child: number }> {
  const runs = `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(work)}]);
    c.once("spawn", () => console.log(c.pid)); process.once("SIGTERM", () => { c.kill("SIGKILL"); process.exit(); }); ${WAITS}`;
  const its = spawn(process.execPath, ["-e", runs], { stdio: ["ignore", "pipe", "inherit"] });
  started.push(its);
  const [said] = (await once(its.stdout, "data")) as [Buffer];
  return { pid: its.pid ?? 0, child: Number(said) };
}
afterEach(() => {
  for (const pid of children.splice(0)) process.kill(pid, "SIGKILL");
});
const children: number[] = [];

const NODE = "node.mojom.NodeService";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const of = (reading: Reading, session: string) => reading.sessions.find((its) => its.session === session);
const nothing: Known = { electron: [], pages: [], started: [] };

it("puts a busy process on the session it runs under, and on no other", async () => {
  const [busy, idle] = await Promise.all([claude(BUSY), claude(WAITS)]);
  children.push(busy.child, idle.child);
  const performance = new Performance(process.pid, processTable(MAC_PROCESSES), () => nothing);
  performance.startedIn("busy", busy.pid, true);
  performance.startedIn("idle", idle.pid, true);
  const [slow, quick] = [performance.reader(), performance.reader()];
  await Promise.all([slow(), quick()]);
  await wait(600);
  // What another reader reads meanwhile takes nothing from this one.
  await quick();
  await wait(600);
  const reading = await slow();
  // On a computer with much else to do it gets less than the whole core it asks for.
  expect(of(reading, "busy")?.cpu).toBeGreaterThan(0.2);
  expect(of(reading, "busy")?.cpu).toBeLessThan(1.2);
  expect(of(reading, "idle")?.cpu).toBeLessThan(0.1);
  // The system tells of them in any order: macOS begins with the newest.
  const its = new Map(of(reading, "idle")?.processes.map((process) => [process.pid, process]));
  expect(its.size).toBe(2);
  expect(its.get(idle.pid)?.parent).toBeNull();
  expect(its.get(idle.child)?.parent).toBe(idle.pid);
  const memory = its.get(idle.child)?.memory ?? 0;
  expect(memory).toBeGreaterThan(2_000_000);
  expect(memory).toBeLessThan(80_000_000);
}, 20_000);

it("puts a command that ended before it was read on the session that ran it, for each reader", async () => {
  const command = "const until = Date.now() + 1500; while (Date.now() < until);";
  const runs = `console.log("up"); process.stdin.once("data", () => {
    const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(command)}]);
    console.log(c.pid); c.once("exit", () => console.log("ended"));
  });`;
  const host = spawn(process.execPath, ["-e", runs], { stdio: ["pipe", "pipe", "inherit"] });
  started.push(host);
  // Node takes nearly 0.1 s to start, which would count as the host's own work below.
  await once(host.stdout, "data");
  const electron = { ...{ pid: host.pid ?? 0, type: "Utility", name: "moonvane session" }, serviceName: NODE };
  const performance = new Performance(process.pid, processTable(MAC_PROCESSES), () => ({
    ...nothing,
    electron: [electron],
  }));
  const readers = [performance.reader(), performance.reader()];
  for (const read of readers) await read();
  host.stdin.write("go");
  const [said] = (await once(host.stdout, "data")) as [Buffer];
  performance.startedIn("a", Number(said), false);
  await once(host.stdout, "data");
  for (const read of readers) {
    const reading = await read();
    expect(of(reading, "a")).toMatchObject({ processes: [{ name: "Ended commands" }] });
    expect((of(reading, "a")?.cpu ?? 0) * (reading.seconds ?? 0)).toBeGreaterThan(0.3);
    // The host's own work: starting the command.
    expect((reading.parts.find(({ part }) => part === "sessions")?.cpu ?? 1) * (reading.seconds ?? 0)).toBeLessThan(
      0.1,
    );
  }
}, 20_000);

it("names each of MoonVane's own processes by what it is for", async () => {
  const its = await claude(WAITS);
  children.push(its.child);
  const performance = (electron: Known["electron"]) =>
    new Performance(process.pid, processTable(MAC_PROCESSES), () => ({ ...nothing, electron })).reader()();
  const partOf = async (name: string, serviceName = NODE, type = "Utility") =>
    (await performance([{ pid: its.pid, type, name, serviceName }])).parts.find(({ processes }) =>
      processes.some(({ pid }) => pid === its.pid),
    )?.part;
  expect(await partOf("moonvane session")).toBe("sessions");
  expect(await partOf("GitHub sync")).toBe("sync");
  expect(await partOf("Claude's handoff")).toBe("reads");
  expect(await partOf("Network Service", "network.mojom.NetworkService")).toBe("other");
  expect(await partOf("GPU", "GPU", "GPU")).toBe("graphics");
}, 20_000);

it.runIf(process.platform === "linux")(
  "counts what forks of one program share once",
  async () => {
    // A subshell is a fork of its shell that starts no program of its own, as Chromium's processes are of one another.
    const its = spawn("bash", ["-c", `x=$(printf '%0100000000d' 0); (read; :) <&0 & (read; :) <&0 & echo up; wait`], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    started.push(its);
    await once(its.stdout, "data");
    const performance = new Performance(process.pid, processTable(MAC_PROCESSES), () => nothing);
    performance.startedIn("a", its.pid ?? 0, false);
    const reading = of(await performance.reader()(), "a");
    expect(reading?.processes).toHaveLength(3);
    expect(reading?.memory).toBeGreaterThan(90_000_000);
    expect(reading?.memory).toBeLessThan(150_000_000);
  },
  20_000,
);

it.runIf(process.platform === "darwin")(
  "never tells the environment of a process that changed its arguments",
  async () => {
    const env = { MOONVANE_CANARY: "secret" };
    const says = (code: string) => {
      const its = spawn(process.execPath, ["--stack-size=900", "-e", `${code} console.log("ready"); ${WAITS}`], {
        ...{ env, stdio: ["ignore", "pipe", "inherit"] },
      });
      started.push(its);
      return its;
    };
    const changed = says('process.title = "t".repeat(4000);');
    const plain = says("");
    await Promise.all([changed, plain].map(({ stdout }) => stdout && once(stdout, "data")));
    const said = execFileSync(MAC_PROCESSES, [`${changed.pid}`, `${plain.pid}`], { encoding: "utf8" });
    expect(said).toContain("tttt");
    expect(said).toContain("\0--stack-size=900\0-e\0");
    expect(said).not.toMatch(/CANARY|secret/);
  },
);

it("names a program by its file and its script, never by what else it was given", () => {
  expect(programOf(["/usr/bin/node", "--max-old-space-size=4096", "/a/node_modules/.bin/vitest", "--token=x"])).toBe(
    "node vitest",
  );
  expect(programOf(["node", "--require", "/a/suppress-warnings.cjs", "--trace-exit", "/a/workers/forks.js"])).toBe(
    "node forks.js",
  );
  // As Chromium's helpers say it on Linux.
  expect(programOf(["/opt/chrome/chrome --type=renderer --user-data-dir=/tmp/profile-a --no-first-run", ""])).toBe(
    "chrome",
  );
  expect(programOf(["/bin/bash", "-lc", "curl -H secret"])).toBe("bash");
  expect(programOf(["node", "-e", "secret()"])).toBe("node");
  for (const [program, option] of [
    ["perl", "-E"],
    ["perl", "-0pe"],
    ["python3", "-Ic"],
    ["bash", "-ceu"],
    ["fish", "-C"],
  ] as const)
    expect(programOf([program, option, "SECRET"])).toBe(program);
  expect(programOf(["sh", "TOKEN=secret cmd"])).toBe("sh");
  expect(programOf(["python3", "-m", "pytest", "-q"])).toBe("python3 pytest");
  expect(programOf(["-zsh"])).toBe("zsh");
  expect(programOf(["/opt/git", "push", "https://token@host"])).toBe("git");
});
