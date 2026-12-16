import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readOpenSessions, writeOpenSessions } from "../src/open-sessions.js";

const ID = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const link = { file: "/work/b/docs/handoffs/b/1-to-2.md", phase: 1, tokens: 520, from: ID, at: 1_766_000_000_000 };
const file = () => join(mkdtempSync(join(tmpdir(), "open-sessions-")), "open-sessions.json");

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
    await writeOpenSessions(f, list);
    expect(await readOpenSessions(f)).toEqual(list);
  });

  it("has none before the first launch wrote the file", async () => {
    expect(await readOpenSessions(file())).toEqual([]);
  });

  it("replaces the list, leaving no temporary file behind", async () => {
    const f = file();
    await writeOpenSessions(f, [
      { cwd: "/work/a", resume: null, mode: null, model: null, title: null, handoff: null, done: false },
    ]);
    await writeOpenSessions(f, []);
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual([]);
    await expect(readOpenSessions(`${f}.tmp`)).resolves.toEqual([]);
  });

  it("reads a file from before sessions had names or Mark done, naming them after their folders, not done", async () => {
    const f = file();
    writeFileSync(f, '[{"cwd":"/work/a","resume":null,"mode":null}]');
    expect(await readOpenSessions(f)).toEqual([
      { cwd: "/work/a", resume: null, mode: null, model: null, title: null, handoff: null, done: false },
    ]);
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
