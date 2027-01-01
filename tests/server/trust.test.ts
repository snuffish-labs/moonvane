// The trust a server keeps, against its real host: by repository, until you forget it or delete the repository.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { type HostMsg, worktreesOf } from "@moonvane/core/protocol";
import { expect, it, vi } from "vitest";
import { KeptSessions } from "../../packages/core/src/runtime/kept-sessions.js";
import { type Run, server } from "./host.js";

const ASKS: HostMsg = {
  type: "card",
  card: {
    ...{ id: "t", kind: "trust", cwd: "/r" },
    settings: { files: [".mcp.json"], hooks: [], mcpServers: [], unreadable: [] },
  },
};

/** A server with acme/api and acme/web, and how a session there says that you ticked Remember. */
function withRepositories() {
  const at = server();
  for (const name of ["api", "web"]) {
    const repo = join(at.folder, "repos/acme", name);
    execFileSync("git", ["init", "-q", repo]);
    const as = ["-c", "user.name=T", "-c", "user.email=t@t"];
    execFileSync("git", ["-C", repo, ...as, "commit", "-q", "--allow-empty", "-m", "One"]);
  }
  const placeOf = (name: string) => worktreesOf(join(at.folder, "repos/acme", name));
  const starts = async (name: string) => {
    const before = at.runs.length;
    await at.says("start", name, "Fix it");
    return at.runs[before] as Run;
  };
  const remembers = ({ opts, say }: Run, name: string, fingerprint = "f1") => {
    const own = { cwd: opts.cwd, fingerprint };
    say({ type: "trust", cwd: placeOf(name), fingerprint, remember: true, own });
  };
  const keptAfterRestart = () => new KeptSessions(join(at.folder, "sessions.json"));
  return { ...at, placeOf, starts, remembers, keptAfterRestart };
}

const trustedOf = ({ opts }: Run) => JSON.parse(opts.trustedEnv ?? "null");
const toldOf = ({ told }: Run) => told.filter((msg) => (msg as { type: string }).type === "trusted");

it("hands the next session what you asked to remember, also after a restart, and one that asks the same", async () => {
  const { starts, says, remembers, placeOf, keptAfterRestart } = withRepositories();
  const [first, second] = [await starts("api"), await starts("api")];
  expect(trustedOf(first)).toEqual({});
  second.say(ASKS);
  remembers(first, "api");
  const folders = { [placeOf("api")]: "f1" };
  await vi.waitFor(() => expect(toldOf(second)).toEqual([{ type: "trusted", folders }]));
  expect(trustedOf(await starts("api"))).toEqual(folders);
  expect(keptAfterRestart().trusted).toEqual(folders);
  // Those that run are started again with it too.
  expect(
    keptAfterRestart()
      .all()
      .map(({ trusted }) => JSON.parse(trusted)),
  ).toEqual([folders, folders, folders]);
  expect(await says("trusted")).toMatch(/\nacme\/api$/);
});

it("keeps nothing of a yes for one session alone", async () => {
  const { starts, says } = withRepositories();
  const run = await starts("api");
  run.say({ type: "trust", cwd: run.opts.cwd, fingerprint: "f1", remember: false });
  expect(await says("trusted")).toContain("No repository is trusted.");
});

it("tells of it only once the card is closed, which the session would else answer again", async () => {
  const { starts, remembers } = withRepositories();
  const run = await starts("api");
  remembers(run, "api");
  expect(toldOf(run)).toEqual([]);
  await vi.waitFor(() => expect(toldOf(run)).toHaveLength(1));
});

it("has the next session ask again once you forget a repository, and those that run when they start again", async () => {
  const { starts, says, remembers, placeOf, keptAfterRestart } = withRepositories();
  const [api, web] = [await starts("api"), await starts("web")];
  remembers(api, "api");
  remembers(web, "web", "f2");
  await vi.waitFor(() => expect(toldOf(web)).toHaveLength(2));
  expect(await says("forget", "API")).toBe("New sessions in acme/api ask again before they load its settings.");
  const folders = { [placeOf("web")]: "f2" };
  expect(trustedOf(await starts("api"))).toEqual(folders);
  const [first, other] = keptAfterRestart().all();
  expect(first?.trusted).toBe(JSON.stringify(folders));
  expect(first?.args).not.toContain("--trusted-before");
  expect(other?.args).toContain("--trusted-before");
  await expect(says("forget", "api")).rejects.toThrow("api isn't trusted.");
});

it("forgets a repository that you delete", async () => {
  const { starts, says, remembers, runs } = withRepositories();
  remembers(await starts("api"), "api");
  runs[0]?.stops();
  await expect(says("delete", "acme/api")).rejects.toThrow("Nothing is deleted yet.");
  expect(await says("trusted")).toContain("acme/api");
  await says("delete", "acme/api", "--yes");
  expect(await says("trusted")).toContain("No repository is trusted.");
});

it("forgets the one you name exactly, where another differs only in case", async () => {
  const { starts, says } = withRepositories();
  const run = await starts("api");
  for (const name of ["acme/api", "Acme/API"])
    run.say({ type: "trust", cwd: worktreesOf(`/repos/${name}`), fingerprint: "f", remember: true });
  await expect(says("forget", "api")).rejects.toThrow("2 trusted repositories are called api");
  await says("forget", "acme/api");
  expect(await says("trusted")).toMatch(/:\nAcme\/API$/);
});
