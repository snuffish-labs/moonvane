import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { trustFingerprint, worktreeFingerprint } from "../../src/claude-code/folder-settings.js";
import { type HostMsg, worktreesOf } from "../../src/protocol.js";
import { argsAfter, KeptSessions } from "../../src/runtime/kept-sessions.js";

const folders: string[] = [];
const fileOf = () => {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-kept-"));
  folders.push(folder);
  return join(folder, "sessions.json");
};
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const id = "11111111-2222-3333-4444-555555555555";
const after = (args: string[], ...said: HostMsg[]) => said.reduce((now, msg) => argsAfter(now, "/repo", msg), args);

it("resumes the conversation in place of starting it again, on the model and mode it has by then", () => {
  const args = ["--fork", "x", "--title=--mode plan", "--model", "opus", "--permission-mode", "auto", "--read-only"];
  expect(
    after(args, { type: "session", id }, { type: "mode", mode: "plan" }, { type: "effort", effort: "low" }),
  ).toEqual(["--read-only", "--resume", id, "--permission-mode", "plan", "--effort", "low"]);
  expect(
    after(["--resume", id, "--effort", "low"], { type: "session", id: null }, { type: "effort", effort: null }),
  ).toEqual([]);
});

it("holds to the trust you gave in the session, until its settings change and it asks again", () => {
  const trusted = after([], { type: "trust", cwd: "/repo", fingerprint: "f", remember: false });
  expect(trusted).toEqual(["--trusted-before", "f"]);
  expect(after(trusted, { type: "trust", cwd: "/other", fingerprint: "g", remember: false })).toEqual(trusted);
  const card = { id: "c", kind: "trust", cwd: "/repo", settings: {} } as unknown as Extract<
    HostMsg,
    { type: "card" }
  >["card"];
  expect(after(trusted, { type: "card", card })).toEqual([]);
});

it("starts a session that makes a template with the draft it drew last, and as any other once the draft is gone", () => {
  const drew = (surface: string): HostMsg => ({ type: "template-draft", surface, dsl: `surface "${surface}" {}` });
  const args = after(["--makes-template", "--read-only"], drew("late"), drew("--resume"));
  expect(args).toEqual(["--makes-template", "--read-only", "--draft-surface=--resume"]);

  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.started({ type: "spawn", id: "1", cwd: "/repo", args, trusted: "{}" });
  kept.told("1", { type: "code-drawings", on: true });
  expect(new KeptSessions(file).all()).toMatchObject([{ args }]);
  kept.told("1", { type: "template-draft-gone" });
  expect(new KeptSessions(file).all()).toMatchObject([{ args: ["--read-only"] }]);
});

it("writes no sign-in, for this user alone, and reads what it wrote", () => {
  const file = fileOf();
  const spawn = { type: "spawn" as const, id: "1", cwd: "/repo", args: [], trusted: "{}" };
  new KeptSessions(file).started({ ...spawn, signIn: { token: "secret" } });
  expect(new KeptSessions(file).all()).toEqual([spawn]);
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

it("doesn't start with none when the file can't be read", () => {
  const file = fileOf();
  for (const text of [
    "{",
    "[]",
    '{"sessions":[]}',
    '{"sessions":[{"type":"spawn"}],"paused":null}',
    '{"sessions":[],"paused":null,"alerts":{"server":"no"}}',
  ]) {
    writeFileSync(file, text);
    expect(() => new KeptSessions(file)).toThrow();
  }
});

it("keeps phone alert choices across restarts", () => {
  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.alert({ sessions: false });
  kept.alert({ server: true });
  expect(new KeptSessions(file).alerts).toEqual({ sessions: false, server: true });
});

it("starts a copy of a past session again where that one ran", () => {
  const file = fileOf();
  const args = ["--fork", id, "--worktree-of", "/repo", "--read-only"];
  const kept = new KeptSessions(file, () => "/elsewhere");
  kept.started({ type: "spawn", id: "1", cwd: "/repo", args, trusted: "{}" });
  kept.heard("1", { type: "trust", cwd: "/elsewhere", fingerprint: "f", remember: false });
  expect(kept.all()).toMatchObject([
    { cwd: "/elsewhere", args: ["--fork", id, "--read-only", "--trusted-before", "f"] },
  ]);
});

it("forgets the trust you took back", () => {
  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.started({
    type: "spawn",
    id: "1",
    cwd: "/repo",
    args: [],
    trusted: '{"/repo":"f"}',
    planTrusted: '{"/repo":"f"}',
  });
  kept.told("1", { type: "trusted", folders: {} });
  expect(new KeptSessions(file).all()).toEqual([{ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }]);
});

it("keeps the yes of a session that loads the settings trusted before, once newer ones are", () => {
  const file = fileOf();
  const top = dirname(file);
  const folder = (name: string, servers: string) => {
    mkdirSync(join(top, name));
    writeFileSync(join(top, name, ".mcp.json"), servers);
    return realpathSync(join(top, name));
  };
  const [web, old, newer] = [folder("web", "{}"), folder("old", "{}"), folder("newer", '{"mcpServers":{}}')];
  const kept = new KeptSessions(file);
  const place = worktreesOf(web);
  kept.trust(place, worktreeFingerprint(old, web));
  const args = ["--worktree-of", web];
  for (const [i, cwd] of [old, newer, join(top, "gone")].entries())
    kept.started({ type: "spawn", id: `${i}`, cwd, args, trusted: "{}" });
  kept.trust(place, worktreeFingerprint(newer, web));
  const argsNow = () => new KeptSessions(file).all().map((one) => one.args);
  expect(argsNow()).toEqual([[...args, "--trusted-before", trustFingerprint(old)], args, args]);
  kept.forget(place);
  expect(argsNow()).toEqual([args, args, args]);
});

it("says so when it can't write that you took a trust back", () => {
  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.trust("/repo", "f");
  rmSync(dirname(file), { recursive: true });
  expect(() => kept.forget("/repo")).toThrow("The trust can't be taken back now");
  mkdirSync(dirname(file));
  kept.forget("/repo");
  expect(new KeptSessions(file).trusted).toEqual({});
});

it("still has after a restart which began, not those that were to end, and the limits you chose", () => {
  const file = fileOf();
  const kept = new KeptSessions(file);
  const spawn = { type: "spawn" as const, cwd: "/repo", args: [], trusted: "{}" };
  for (const one of ["1", "2"]) kept.started({ ...spawn, id: one, first: "Fix it" });
  kept.begun("1");
  kept.stopsAfter("2");
  kept.limit({ atOnce: 2 });
  kept.limit({ hours: 24 });
  const after = new KeptSessions(file);
  expect(after.all()).toEqual([{ ...spawn, id: "1" }]);
  expect(after.limits).toEqual({ atOnce: 2, hours: 24 });
});
