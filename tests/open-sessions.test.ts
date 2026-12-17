import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readOpenSessions, writeOpenSessions } from "../src/open-sessions.js";

const ID = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const link = { file: "/work/b/docs/handoffs/b/1-to-2.md", phase: 1, tokens: 520, from: ID, at: 1_766_000_000_000 };
const file = () => join(mkdtempSync(join(tmpdir(), "open-sessions-")), "open-sessions.json");
const A = { cwd: "/work/a", resume: null, mode: null, model: null, title: null, handoff: null, done: false };

describe("open sessions", () => {
  it("reads back the list it wrote", async () => {
    const f = file();
    const list = [
      {
        cwd: "/work/a",
        resume: ID,
        mode: "plan" as const,
        model: "sonnet",
        title: "Fix the login",
        handoff: null,
        done: true,
      },
      { cwd: "/work/b", resume: null, mode: null, model: null, title: null, handoff: link, done: false },
    ];
    const workspaces = [
      { root: { dir: "row" as const, ratio: 0.4, a: { tabs: [1], active: 1 }, b: { tabs: [0], active: 0 } }, focus: 0 },
    ];
    await writeOpenSessions(f, { sessions: list, workspaces });
    expect(await readOpenSessions(f)).toEqual({ sessions: list, workspaces, layoutError: null });
  });

  it("has none before the first launch wrote the file", async () => {
    expect(await readOpenSessions(file())).toEqual({ sessions: [], workspaces: [], layoutError: null });
  });

  it("replaces the file, leaving no temporary file behind", async () => {
    const f = file();
    await writeOpenSessions(f, { sessions: [{ ...A }], workspaces: [] });
    await writeOpenSessions(f, { sessions: [], workspaces: [] });
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ sessions: [], workspaces: [] });
    await expect(readOpenSessions(`${f}.tmp`)).resolves.toEqual({ sessions: [], workspaces: [], layoutError: null });
  });

  it("reads a file from before sessions had names, Mark done or workspaces, each session in a row of its own", async () => {
    const f = file();
    writeFileSync(f, '[{"cwd":"/work/a","resume":null,"mode":null}]');
    expect(await readOpenSessions(f)).toEqual({ sessions: [A], workspaces: [], layoutError: null });
  });

  it("leaves out workspaces that name a session the file doesn't hold, or one twice, and keeps the sessions", async () => {
    const f = file();
    const sessions = [A, { ...A, cwd: "/work/b" }];
    for (const [workspaces, error] of [
      [{ root: { tabs: [0], active: 0 }, focus: 0 }, /workspaces is not a list/],
      [[{ root: { tabs: [0], active: 0 }, focus: 1 }], /focuses a session it doesn't hold/],
      [[{ root: { tabs: [2], active: 2 }, focus: 2 }], /isn't in the list/],
      [
        [{ root: { dir: "row", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [0], active: 0 } }, focus: 0 }],
        /two places/,
      ],
      [[{ root: { tabs: [0], active: 1 }, focus: 0 }], /doesn't hold/],
      [
        [{ root: { dir: "up", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 }],
        /split is not one/,
      ],
    ] as const) {
      writeFileSync(f, JSON.stringify({ sessions, workspaces }));
      const read = await readOpenSessions(f);
      expect(read).toMatchObject({ sessions, workspaces: [] });
      expect(read.layoutError?.message).toMatch(error);
    }
  });

  it("refuses a file that isn't a list of sessions, naming the file", async () => {
    const f = file();
    for (const [content, error] of [
      ["{", /JSON/],
      ['{"cwd":"/work/a"}', /is not a list of sessions/],
      ['[{"resume":null,"mode":null}]', /a session has no folder/],
      [`[{"cwd":"/a","resume":"../../etc","mode":null}]`, /is not a session id/],
      [`[{"cwd":"/a","resume":null,"mode":"bypassPermissions"}]`, /mode must be one of/],
      [`[{"cwd":"/a","resume":null,"mode":null,"title":3}]`, /title is not text/],
      [`[{"cwd":"/a","resume":null,"mode":null,"done":"yes"}]`, /done is not true or false/],
      [`[{"cwd":"/a","resume":null,"mode":null,"handoff":{"file":"/a/h.md"}}]`, /handoff is not one/],
    ] as const) {
      writeFileSync(f, content);
      await expect(readOpenSessions(f)).rejects.toThrow(error);
    }
  });
});
