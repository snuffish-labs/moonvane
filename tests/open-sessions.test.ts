import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readOpenSessions, writeOpenSessions } from "../src/open-sessions.js";

const ID = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const file = () => join(mkdtempSync(join(tmpdir(), "open-sessions-")), "open-sessions.json");

describe("open sessions", () => {
  it("reads back the list it wrote", async () => {
    const f = file();
    const list = [
      { cwd: "/work/a", resume: ID, mode: "plan" as const },
      { cwd: "/work/b", resume: null, mode: null },
    ];
    await writeOpenSessions(f, list);
    expect(await readOpenSessions(f)).toEqual(list);
  });

  it("has none before the first launch wrote the file", async () => {
    expect(await readOpenSessions(file())).toEqual([]);
  });

  it("replaces the list, leaving no temporary file behind", async () => {
    const f = file();
    await writeOpenSessions(f, [{ cwd: "/work/a", resume: null, mode: null }]);
    await writeOpenSessions(f, []);
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual([]);
    await expect(readOpenSessions(`${f}.tmp`)).resolves.toEqual([]);
  });

  it("refuses a file that isn't a list of sessions, naming the file", async () => {
    const f = file();
    for (const [content, error] of [
      ["{", /JSON/],
      ['{"cwd":"/work/a"}', /is not a list of sessions/],
      ['[{"resume":null,"mode":null}]', /a session has no folder/],
      [`[{"cwd":"/a","resume":"../../etc","mode":null}]`, /is not a session id/],
      [`[{"cwd":"/a","resume":null,"mode":"bypassPermissions"}]`, /mode must be one of/],
    ] as const) {
      writeFileSync(f, content);
      await expect(readOpenSessions(f)).rejects.toThrow(error);
    }
  });
});
