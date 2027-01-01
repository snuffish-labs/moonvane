import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { readSurfaceKit } from "@moonvane/core/surface-kit";
import { afterEach, expect, it, vi } from "vitest";
import { serveTemplateDrafts } from "../../../src/main/templates/serve-template-drafts.js";
import { draftArgs, yourSource } from "../../../src/main/templates/template-drafts.js";
import { listShelves } from "../../../src/main/templates/templates.js";
import type { TemplateDraft } from "../../../src/shared/templates.js";

const LATE = 'surface "late" title="Late orders by week" { text "Week 12 ran late" }';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A profile's folder of drafts, served; `again` serves the same folder anew, as after a restart. */
function served(
  root = realpathSync(mkdtempSync(join(tmpdir(), "mv-drafts-"))),
  // Name and save is main-sessions' own path, and its tests press it (tests/main/sessions/main-sessions.test.ts).
  save: (cwd: unknown, dsl: string, as: unknown) => Promise<string> = async () => {
    throw new Error("Nothing is saved in these tests");
  },
) {
  if (!roots.includes(root)) roots.push(root);
  const [dir, trash, library] = [join(root, "template-drafts"), join(root, "trash"), join(root, "library")];
  mkdirSync(trash, { recursive: true });
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const changed = vi.fn();
  // Which session it is, and in which folder, is main-sessions' own too: here it answers with what it was asked for.
  const talk = async (id: string, begin: (folder: string) => string | null, past: unknown, cwd: unknown) =>
    JSON.stringify([id, past ?? begin(String(cwd)), cwd]);
  const edited = vi.fn();
  const { keep, left } = serveTemplateDrafts({
    handle: (channel, answer) => void handlers.set(channel, answer),
    dir,
    save,
    // Electron's trash is the one thing here that isn't the real one: a folder stands in for it.
    trash: async (path) => renameSync(path, join(trash, basename(path))),
    changed,
    talk,
    // None of these drafts changes a template: change-a-template.test.ts has those, with the real shelves.
    shelves: { library, dirOf: () => library, hand: () => undefined, changed: () => undefined },
    sourceFor: (_cwd, dsl) => dsl,
    gone: () => undefined,
    edited,
  });
  const ask = async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(...args);
  const list = async () => (await ask("template-drafts:list")) as TemplateDraft[];
  const start = async (asked: string) => String(await ask("template-drafts:start", asked));
  return {
    ...{ root, dir, trash, library, changed, edited, ask, list, start, left },
    keep: (id: string, part: Parameters<typeof keep>[1]) => keep(id, part, root),
    yours: (id: string) => yourSource(dir, id, (dsl) => dsl),
    again: () => served(root, save),
  };
}

it("keeps a draft from the first sentence, with no name and no shelf, and has it after a restart", async () => {
  const s = served();
  expect(await s.list()).toEqual([]);
  const id = await s.start("Which weeks did orders run late?");
  expect(await s.list()).toEqual([
    {
      id,
      asked: "Which weeks did orders run late?",
      title: null,
      drawn: false,
      changed: expect.any(Number),
      of: null,
      untouched: false,
      problem: null,
      macros: null,
      folder: null,
      unkept: null,
    },
  ]);
  expect(await s.ask("template-drafts:read", id)).toEqual({
    dsl: "",
    shown: null,
    others: [],
    mine: false,
  });
  expect(readdirSync(s.dir)).toEqual([`${id}.json`]);

  await s.ask("template-drafts:write", id, LATE);
  expect(s.edited.mock.calls).toEqual([[id]]);
  const after = s.again();
  expect(await after.list()).toMatchObject([{ id, title: "Late orders by week", drawn: true, problem: null }]);
  expect(await after.ask("template-drafts:read", id)).toEqual({
    dsl: LATE,
    shown: null,
    others: [],
    mine: true,
  });
});

it("keeps what you say first in a blank draft's session, and drops one that is still blank when that goes", async () => {
  const s = served();
  const id = await s.start("  ");
  expect(await s.list()).toMatchObject([{ id, asked: "", drawn: false, of: null, problem: null }]);
  // Its session begins with no message of yours.
  expect(await s.ask("template-drafts:talk", id, "/work/shop-web")).toBe(JSON.stringify([id, null, "/work/shop-web"]));
  await s.keep(id, { asked: "Which weeks did orders run late?" });
  await s.keep(id, { asked: "Mark the worst day" });
  expect(await s.list()).toMatchObject([{ id, asked: "Which weeks did orders run late?" }]);
  await s.left(id);
  expect(await s.list()).toHaveLength(1);

  const blank = await s.start("");
  await s.left(blank);
  expect(await s.list()).toMatchObject([{ id }]);
  // Drawn by you in the source, it holds something of yours.
  const drawn = await s.start("");
  await s.ask("template-drafts:write", drawn, LATE);
  await s.left(drawn);
  expect(await s.list()).toHaveLength(2);
  // It can be opened as a session all the same, where you say first what you ask for.
  expect(await s.ask("template-drafts:talk", drawn, "/work")).toBe(JSON.stringify([drawn, null, "/work"]));
  await s.keep(drawn, { asked: "Mark the worst day" });
  expect(await s.list()).toContainEqual(expect.objectContaining({ id: drawn, asked: "Mark the worst day" }));
  // With a picture alone something was said too.
  const pictured = await s.start("");
  await s.keep(pictured, { asked: "" });
  await s.left(pictured);
  expect(await s.list()).toContainEqual(expect.objectContaining({ id: pictured, asked: "From a picture" }));
});

it("knows the source you wrote yourself until its session draws, also after a restart", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  await s.keep(id, { dsl: LATE });
  expect(s.yours(id)).toBeNull();
  const mine = LATE.replace("Week 12", "Week 13");
  await s.ask("template-drafts:write", id, mine);
  const after = s.again();
  // What its session says once it has yours is no drawing.
  await after.keep(id, { dsl: mine });
  expect(after.yours(id)).toBe(mine);
  await after.keep(id, { dsl: LATE });
  expect(after.yours(id)).toBeNull();
  expect(after.yours(id.replace(/^./, (c) => (c === "0" ? "1" : "0")))).toBeNull();
});

it("keeps what is drawn as the talk goes, also when it can't be shown yet, and says what is wrong with it", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  await s.ask("template-drafts:write", id, 'surface "late" title="Late orders" {\n  nonsense "y"\n}');
  expect(await s.list()).toMatchObject([
    { title: "Late orders", drawn: true, problem: { message: expect.stringContaining("nonsense"), line: 2 } },
  ]);
  await s.ask("template-drafts:write", id, "not a surface");
  expect((await s.list())[0]).toMatchObject({ title: null, drawn: true, problem: { message: expect.any(String) } });
  await s.ask("template-drafts:write", id, LATE);
  expect(await s.list()).toMatchObject([{ asked: "Which weeks did orders run late?", problem: null }]);
  // In one rename: no half-written file is left beside it.
  expect(readdirSync(s.dir)).toEqual([`${id}.json`]);
});

it("lists a drawing with code as text, like any other", async () => {
  const s = served();
  const id = await s.start("A clock that ticks");
  const code = 'surface "clock" title="Clock" { sandbox "<script>document.title = 1</script>" label="A clock" }';
  await s.ask("template-drafts:write", id, code);
  expect(await s.list()).toMatchObject([{ id, title: "Clock", drawn: true, problem: null }]);
  expect(await s.ask("template-drafts:read", id)).toMatchObject({ dsl: code });
});

it("lists the draft changed last first", async () => {
  const s = served();
  const first = await s.start("Which weeks did orders run late?");
  const second = await s.start("How does an order ship?");
  utimesSync(join(s.dir, `${first}.json`), new Date(2_000_000), new Date(2_000_000));
  utimesSync(join(s.dir, `${second}.json`), new Date(1_000_000), new Date(1_000_000));
  expect((await s.list()).map((d) => d.id)).toEqual([first, second]);
  await s.ask("template-drafts:write", second, LATE);
  expect((await s.list()).map((d) => d.id)).toEqual([second, first]);
});

it("is no shelf: no list of templates has a draft, and no session is told of one", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  await s.ask("template-drafts:write", id, LATE);
  expect(listShelves(s.library, [s.root], {}, [], {})).toMatchObject({ own: [], projects: [{ templates: [] }] });
  const told = { untold: [], used: [], most: 20, offer: false };
  expect(readSurfaceKit(s.root, s.library, told)).toMatchObject({ prompt: null, listsOwn: false });
  expect(existsSync(s.library)).toBe(false);
});

it("moves a deleted draft to the trash", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  await s.ask("template-drafts:write", id, LATE);
  await s.ask("template-drafts:delete", id);
  expect(await s.list()).toEqual([]);
  expect(JSON.parse(readFileSync(join(s.trash, `${id}.json`), "utf8"))).toMatchObject({
    asked: "Which weeks did orders run late?",
    dsl: LATE,
  });
  await expect(s.ask("template-drafts:delete", id)).rejects.toThrow("There is no such draft");
});

it("tells the window after each change, also one that was refused, and not after a read", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  expect(s.changed).toHaveBeenCalledTimes(1);
  await s.list();
  await s.ask("template-drafts:read", id);
  expect(s.changed).toHaveBeenCalledTimes(1);
  await s.ask("template-drafts:write", id, LATE);
  await expect(s.ask("template-drafts:save", id, null, { name: "Late", when: null, shelf: "own" })).rejects.toThrow(
    "Nothing is saved",
  );
  // The save was refused, so the draft is still there.
  expect(await s.list()).toMatchObject([{ id }]);
  await s.ask("template-drafts:delete", id);
  expect(s.changed).toHaveBeenCalledTimes(4);
});

it("saves a draft as it was when that was asked: what comes while it is saved waits, and finds the draft gone", async () => {
  let saved = (_path: string) => {};
  const save = vi.fn(() => new Promise<string>((resolve) => void (saved = resolve)));
  const s = served(undefined, save);
  const id = await s.start("Which weeks did orders run late?");
  await s.ask("template-drafts:write", id, LATE);
  const as = { name: "Late orders by week", when: null, shelf: "own" };

  const saving = s.ask("template-drafts:save", id, null, as);
  const written = s.ask("template-drafts:write", id, LATE.replace("Week 12", "Week 13"));
  const again = s.ask("template-drafts:save", id, null, as);
  // What its session draws meanwhile waits like the window's write.
  const drawn = s.keep(id, { dsl: LATE.replace("Week 12", "Week 14") });
  const refused = Promise.all([
    expect(written).rejects.toThrow("There is no such draft"),
    expect(again).rejects.toThrow("There is no such draft"),
    expect(drawn).rejects.toThrow("There is no such draft"),
  ]);
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  // The later write hasn't reached the file that is being saved.
  expect(await s.ask("template-drafts:read", id)).toMatchObject({ dsl: LATE });
  saved("library/late-orders-by-week.kdl");
  expect(await saving).toBe("library/late-orders-by-week.kdl");
  await refused;
  expect(save).toHaveBeenCalledExactlyOnceWith(null, LATE, as);
  expect(await s.list()).toEqual([]);
});

it("keeps what its session says of a draft, in place of what it had of that, and has it after a restart", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  const sets = { shown: "Last week", others: [{ name: "A week with no orders", data: { late: 0 } }] };
  const talk = { cwd: "/work/shop-web", session: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" };
  expect(await s.ask("template-drafts:talk", id, "/work/shop-api")).toBe(
    JSON.stringify([id, "Which weeks did orders run late?", "/work/shop-api"]),
  );
  // The data the draft shows is in its source, before and after Claude names it.
  await s.keep(id, { dsl: LATE });
  expect(await s.ask("template-drafts:read", id)).toEqual({
    dsl: LATE,
    shown: null,
    others: [],
    mine: false,
  });
  await s.keep(id, sets);
  await s.keep(id, { talk });
  expect(s.changed).toHaveBeenCalledTimes(4);

  const after = s.again();
  expect(await after.list()).toMatchObject([{ id, folder: "/work/shop-web" }]);
  expect(await after.ask("template-drafts:read", id)).toEqual({ dsl: LATE, ...sets, mine: false });
  // It goes on where its talk is, whichever folder the window is in by then.
  expect(await after.ask("template-drafts:talk", id, "/work/shop-api")).toBe(
    JSON.stringify([id, talk, "/work/shop-api"]),
  );
  // Drawn again with other data, that is what its first set is, under the same name.
  const next = LATE.replace("Week 12", "Week 13");
  await after.keep(id, { dsl: next });
  expect(await after.ask("template-drafts:read", id)).toEqual({ dsl: next, ...sets, mine: false });
});

it("lists a draft with why what Claude drew last couldn't be kept, until it keeps a drawing again", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  const other = await s.start("How does an order ship?");
  const unkept = async () => Object.fromEntries((await s.list()).map((d) => [d.id, d.unkept]));
  // A folder is in the way where the draft is written before its rename, which stops root too.
  const inTheWay = join(s.dir, `${id}.json.tmp`);
  mkdirSync(inTheWay);
  s.changed.mockClear();
  await expect(s.keep(id, { dsl: LATE })).rejects.toThrow("EISDIR");
  expect(s.changed).toHaveBeenCalledTimes(1);
  expect(await unkept()).toEqual({ [id]: expect.stringContaining("EISDIR"), [other]: null });
  rmSync(inTheWay, { recursive: true });
  // What else its session says doesn't bring the drawing back.
  await s.keep(id, { talk: { cwd: "/work/shop-web", session: null } });
  expect((await unkept())[id]).toContain("EISDIR");
  await s.keep(id, { dsl: LATE });
  expect(await unkept()).toEqual({ [id]: null, [other]: null });
});

it("leaves a draft's file as it is when its session says again what it holds", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  const talk = { cwd: "/work/shop-web", session: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" };
  const said = [{ dsl: LATE }, { shown: "Last week", others: [{ name: "No orders", data: { late: 0 } }] }, { talk }];
  for (const part of said) await s.keep(id, part);
  const file = join(s.dir, `${id}.json`);
  const before = new Date("2026-03-02T09:00:00Z");
  utimesSync(file, before, before);
  // As after MoonVane came back to a session that ran on: the draft isn't the one changed last for that.
  for (const part of said) await s.keep(id, part);
  expect(statSync(file).mtimeMs).toBe(before.getTime());
  await s.keep(id, { dsl: LATE.replace("Week 12", "Week 13") });
  expect(statSync(file).mtimeMs).toBeGreaterThan(before.getTime());
});

it("names the surface a draft holds to the session that goes on drawing it", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  expect(draftArgs(s.dir, id)).toEqual([]);
  await s.keep(id, { dsl: LATE });
  expect(draftArgs(s.dir, id)).toEqual(["--draft-surface=late"]);
  // Any other session has none, and neither has one whose draft is gone or can't be read as a surface.
  expect(draftArgs(s.dir, undefined)).toEqual([]);
  await s.keep(id, { dsl: "not a surface" });
  expect(draftArgs(s.dir, id)).toEqual([]);
  await s.ask("template-drafts:delete", id);
  expect(draftArgs(s.dir, id)).toEqual([]);
});

it("refuses data to try a draft with that is more than three sets, or has a set without a name", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  const set = (name: string) => ({ name, data: { late: 5 } });
  const first = { shown: "Last week", others: [set("No orders")] };
  await s.keep(id, first);
  await expect(s.keep(id, { shown: "Last week", others: ["1", "2", "3"].map(set) })).rejects.toThrow(
    "2 sets of data at most beside the one it shows",
  );
  await expect(s.keep(id, { shown: "Last week", others: [set(" ")] })).rejects.toThrow("Each set of data has a name");
  await expect(s.keep(id, { shown: "a".repeat(81), others: [] })).rejects.toThrow("Each set of data has a name");
  const big = (size: number) => ({ shown: "Last week", others: [{ name: "Big", data: { all: "a".repeat(size) } }] });
  await expect(s.keep(id, big(1_000_001))).rejects.toThrow("more data than a draft keeps");
  expect(await s.ask("template-drafts:read", id)).toEqual({ dsl: "", ...first, mine: false });
  // Its source and its other sets each have room of their own: a set that was kept never stops a later drawing.
  await s.keep(id, big(999_900));
  await s.ask("template-drafts:write", id, `${LATE}\n# ${"a".repeat(999_000)}`);
  expect(await s.ask("template-drafts:read", id)).toMatchObject({ shown: "Last week", others: [{ name: "Big" }] });
  // A talk that isn't one is refused where it is written, and the draft stays one that can be read.
  await expect(s.keep(id, { talk: { cwd: "/work", session: "../other" } })).rejects.toThrow("named by its id");
  expect(await s.ask("template-drafts:read", id)).toMatchObject({ shown: "Last week" });
  // A file someone changed by hand is checked like any other: its talk is in a Claude Code session, by its id.
  const kept = JSON.parse(readFileSync(join(s.dir, `${id}.json`), "utf8"));
  writeFileSync(join(s.dir, `${id}.json`), JSON.stringify({ ...kept, talk: { cwd: "/work", session: "../other" } }));
  await expect(s.ask("template-drafts:talk", id, "/work")).rejects.toThrow("Its file holds no draft");
});

it("says that the template is saved when only removing its draft failed", async () => {
  const s = served(undefined, async () => {
    // The draft's file goes while the template is written, as when someone empties the folder by hand.
    rmSync(join(s.dir, `${id}.json`));
    return "library/late-orders-by-week.kdl";
  });
  const id = await s.start("Which weeks did orders run late?");
  await s.ask("template-drafts:write", id, LATE);
  await expect(s.ask("template-drafts:save", id, null, { name: "Late", when: null, shelf: "own" })).rejects.toThrow(
    "The template is saved, as library/late-orders-by-week.kdl, but its draft couldn't be removed: There is no such draft",
  );
});

it("takes only a draft's id, and only text, where they enter main", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  writeFileSync(join(s.root, "secret.json"), JSON.stringify({ asked: "no", dsl: "no" }));
  for (const bad of ["../secret", `../template-drafts/${id}`, `${id}.json`, "", id.toUpperCase()]) {
    await expect(s.ask("template-drafts:read", bad)).rejects.toThrow("There is no such draft");
    await expect(s.ask("template-drafts:write", bad, LATE)).rejects.toThrow("There is no such draft");
    await expect(s.ask("template-drafts:delete", bad)).rejects.toThrow("There is no such draft");
  }
  await expect(s.ask("template-drafts:read", 7)).rejects.toThrow("A draft's id must be text");
  await expect(s.ask("template-drafts:write", id, { dsl: LATE })).rejects.toThrow("A surface's source must be text");
  await expect(s.ask("template-drafts:start", null)).rejects.toThrow("What a draft is for must be text");
  await expect(s.ask("template-drafts:start", "a".repeat(16_001))).rejects.toThrow("more than a draft keeps");
  await expect(s.ask("template-drafts:write", id, "a".repeat(1_000_001))).rejects.toThrow("more than a draft keeps");
  expect(readdirSync(s.dir)).toEqual([`${id}.json`]);
  expect(await s.ask("template-drafts:read", id)).toMatchObject({ dsl: "" });
});

it("lists a draft whose file can't be read with why, so it can be deleted, and reads nothing through a link", async () => {
  const s = served();
  const id = await s.start("Which weeks did orders run late?");
  const [broken, shapeless, linked] = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "33333333-3333-4333-8333-333333333333",
  ];
  writeFileSync(join(s.dir, `${broken}.json`), "{ half a file");
  writeFileSync(join(s.dir, `${shapeless}.json`), JSON.stringify({ asked: 7 }));
  writeFileSync(join(s.root, "elsewhere.json"), JSON.stringify({ asked: "Not a draft of yours", dsl: LATE }));
  symlinkSync(join(s.root, "elsewhere.json"), join(s.dir, `${linked}.json`));
  // What isn't named as a draft is none.
  writeFileSync(join(s.dir, "notes.txt"), "mine");
  writeFileSync(join(s.dir, "late-orders.json"), JSON.stringify({ asked: "x", dsl: "" }));

  const listed = Object.fromEntries((await s.list()).map((d) => [d.id, d]));
  expect(Object.keys(listed).sort()).toEqual([broken, shapeless, linked, id].sort());
  expect(listed[broken]).toMatchObject({
    asked: "",
    drawn: false,
    problem: { message: expect.stringContaining("JSON") },
  });
  expect(listed[shapeless]?.problem?.message).toBe("Its file holds no draft");
  expect(listed[linked]).toMatchObject({
    asked: "",
    title: null,
    problem: { message: expect.stringContaining("link") },
  });
  await expect(s.ask("template-drafts:read", linked)).rejects.toThrow("It is a link");
  await expect(s.ask("template-drafts:write", linked, LATE)).rejects.toThrow("It is a link");
  await expect(s.ask("template-drafts:read", broken)).rejects.toThrow("JSON");

  await s.ask("template-drafts:delete", broken);
  expect(existsSync(join(s.trash, `${broken}.json`))).toBe(true);
  // The link goes, and not what it points at.
  await s.ask("template-drafts:delete", linked);
  expect((await s.list()).map((d) => d.id).sort()).toEqual([shapeless, id].sort());
  expect(JSON.parse(readFileSync(join(s.root, "elsewhere.json"), "utf8")).asked).toBe("Not a draft of yours");
});
