import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { type Carried, carriedOf, carry, keptBeside, settle } from "../../src/conversation/carried.js";
import { findTranscript, transcriptCwd } from "../../src/conversation/cwd.js";
import { keepSaid, readSaid } from "../../src/conversation/said.js";
import type { SaidBy } from "../../src/protocol.js";
import { keepChecklist, readChecklist } from "../../src/session/checklist-store.js";

// Before the module that asks where Claude Code keeps its conversations.
const home = vi.hoisted(() => {
  const { mkdtempSync } = process.getBuiltinModule("node:fs");
  process.env.HOME = mkdtempSync(`${process.getBuiltinModule("node:os").tmpdir()}/moonvane-carried-`);
  return process.env.HOME;
});

const ID = "7d1c7a52-5d3b-4b0e-9a55-1f2f6c1f0b11";
const BY: SaidBy = { who: "moonvane", label: "restart" };
const FROM = join(realpathSync(home), "srv/cart");
const projectOf = (folder: string) => join(home, ".claude/projects", folder.replace(/[^a-zA-Z0-9]/g, "-"));
const lines = (...entries: object[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");

/** What is kept of a conversation on the server, which is this computer too in this test until it is packed. */
function there(): Carried {
  const project = projectOf(FROM);
  mkdirSync(FROM, { recursive: true });
  mkdirSync(join(project, ID, "subagents"), { recursive: true });
  writeFileSync(
    join(project, `${ID}.jsonl`),
    `${lines({ uuid: "m1", cwd: FROM }, { type: "file-history-snapshot" }, { cwd: `${FROM}/src` }, { cwd: `${FROM}-2` })}{"cut`,
  );
  writeFileSync(join(project, ID, "subagents", "agent-1.jsonl"), lines({ cwd: FROM }));
  keepSaid("m1", BY);
  keepSaid("another session's", BY);
  keepChecklist(ID, [{ message: "m1", items: [{ text: "Round once", status: "done" }], choices: [] }]);
  const carried = carriedOf(JSON.parse(JSON.stringify(carry(ID, FROM))));
  if (!carried) throw new Error("It can't be read.");
  for (const kept of [".claude", ".moonvane"]) rmSync(join(home, kept), { recursive: true });
  return carried;
}

let folder = "";
beforeEach(() => {
  for (const kept of [".claude", ".moonvane"]) rmSync(join(home, kept), { recursive: true, force: true });
  folder = realpathSync(mkdtempSync(join(home, "cart-")));
});

it("puts a conversation where one in the new folder goes on with it", () => {
  const carried = there();
  settle(carried, folder);
  const read = (file: string) =>
    readFileSync(join(projectOf(folder), file), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).cwd);
  // A folder beside it only begins with the same letters.
  expect(read(`${ID}.jsonl`)).toEqual([folder, `${folder}/src`, `${FROM}-2`]);
  expect(read(`${ID}/subagents/agent-1.jsonl`)).toEqual([folder]);
  expect(keptBeside(carried, folder)).toBe(join(projectOf(folder), ID));
  expect([...readSaid()]).toEqual([["m1", BY]]);
  expect(readChecklist(ID)).toHaveLength(1);
});

it("takes it away again", () => {
  const undo = settle(there(), folder);
  undo();
  expect(existsSync(join(projectOf(folder), `${ID}.jsonl`))).toBe(false);
  expect(existsSync(join(projectOf(folder), ID))).toBe(false);
});

it("sets one that is here from before aside, in any folder, and puts it back when it takes the other away", () => {
  const carried = there();
  const before = join(projectOf("/code/cart"), `${ID}.jsonl`);
  mkdirSync(projectOf("/code/cart"), { recursive: true });
  writeFileSync(before, "from before");
  const undo = settle(carried, folder);
  // It throws where there are two.
  expect(findTranscript(ID)).toBe(join(projectOf(folder), `${ID}.jsonl`));
  const [aside = ""] = readdirSync(projectOf("/code/cart"));
  expect(readFileSync(join(projectOf("/code/cart"), aside), "utf8")).toBe("from before");
  undo();
  expect(findTranscript(ID)).toBe(before);
});

it("knows the folder by where a link to it leads, as Claude Code does", () => {
  const real = realpathSync(mkdtempSync(join(home, "real-")));
  const link = join(home, `link-${Date.now()}`);
  symlinkSync(real, link);
  mkdirSync(projectOf(real), { recursive: true });
  writeFileSync(join(projectOf(real), `${ID}.jsonl`), lines({ cwd: real }));
  settle(carry(ID, link), folder);
  expect(transcriptCwd(join(projectOf(folder), `${ID}.jsonl`))).toBe(folder);
});

it("says so when the folder's path is too long for Claude Code to find it by", () => {
  const long = join(folder, "a".repeat(200));
  mkdirSync(long);
  expect(() => settle(there(), long)).toThrow("too long");
});
