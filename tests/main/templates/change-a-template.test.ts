import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { trustFingerprint } from "@moonvane/core/folder-settings";
import { saveTemplate } from "@moonvane/core/surface-kit";
import { afterEach, expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { serveTemplateDrafts, sourceIn } from "../../../src/main/templates/serve-template-drafts.js";
import { serveTemplates } from "../../../src/main/templates/serve-templates.js";
import { yourSource } from "../../../src/main/templates/template-drafts.js";
import { TemplateUses } from "../../../src/main/templates/template-uses.js";
import type { Shelves, TemplateDraft, TemplateRef } from "../../../src/shared/templates.js";

const DATA = '# $data: {"note":"Week 12 ran late"}';
const LATE = `# template: Late orders by week\n# when: To see which weeks ran late.\n${DATA}\nsurface "late" title="Late" {\n  text $data.note\n}\n`;
const ROWS = 'surface "rows" title="Orders" {\n  order-row no="1042"\n}\n';
const MACROS = 'define "order-row" params=["no"] {\n  text $param.no\n}\n';

const ending: (() => void)[] = [];
afterEach(() => {
  for (const end of ending.splice(0)) end();
});

/** A profile, and a project you trusted for good with a kit; the shelves and the drafts are both served for real. */
function served(
  root = realpathSync(mkdtempSync(join(tmpdir(), "mv-change-"))),
  trusted: Record<string, string> | null = null,
) {
  const [library, shop, dir, trash] = [
    join(root, "library"),
    join(root, "shop-web"),
    join(root, "template-drafts"),
    join(root, "trash"),
  ];
  const kit = join(shop, ".moonvane/surfaces");
  if (!trusted) {
    for (const made of [library, kit, trash]) mkdirSync(made, { recursive: true });
    writeFileSync(join(library, "late-orders.kdl"), LATE);
    writeFileSync(join(kit, "rows.kdl"), ROWS);
    writeFileSync(join(kit, "macros.kdl"), MACROS);
    ending.push(() => rmSync(root, { recursive: true, force: true }));
  }
  const trusts = trusted ?? { [shop]: trustFingerprint(shop) };
  let untold = [join(library, "late-orders.kdl")];
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const handle = (channel: string, answer: (...args: unknown[]) => unknown) => void handlers.set(channel, answer);
  const known = new KnownFolders(() => []);
  const [changed, shelvesChanged, gone] = [vi.fn(), vi.fn(), vi.fn()];
  // Electron's trash is the one thing here that isn't the real one: a folder stands in for it.
  const toTrash = vi.fn(async (path: string) => renameSync(path, join(trash, basename(path))));
  const hand = (folders: readonly string[]) => known.hand(folders);
  const shelves = serveTemplates({
    handle,
    library,
    projects: async () => [shop],
    worktrees: join(root, "worktrees"),
    trusted: () => trusts,
    keepTrust: async () => undefined,
    untold: () => untold,
    changeUntold: async (change) => void (untold = change(untold)),
    uses: new TemplateUses(join(root, "template-uses.json")),
    trash: toTrash,
    folder: (cwd) => known.check(cwd, root),
    hand,
    drafts: { dir, changed },
    changed: shelvesChanged,
    failed: (err) => {
      throw err;
    },
  });
  ending.unshift(shelves.close);
  const sentTo = (cwd: string, dsl: string, of: string | null) => sourceIn(library, trusts, cwd, dsl, of);
  const { keep } = serveTemplateDrafts({
    handle,
    dir,
    // Where a new template goes is main-sessions' own, and its tests press it.
    save: async (_cwd, dsl, as) => saveTemplate(library, dsl, as as Parameters<typeof saveTemplate>[2]),
    trash: toTrash,
    changed,
    talk: async (_id, begin, _talk, cwd) => String(begin(String(cwd))),
    sourceFor: sentTo,
    shelves: { library, dirOf: shelves.dirOf, hand, changed: shelvesChanged },
    gone,
    edited: () => undefined,
  });
  const ask = async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(...args);
  const own = (file: string): TemplateRef => ({ shelf: "own", file });
  const project = (file: string): TemplateRef => ({ shelf: "project", folder: shop, file });
  const edit = async (at: TemplateRef) => String(await ask("template-drafts:edit", at));
  const list = async () => (await ask("template-drafts:list")) as TemplateDraft[];
  const dslOf = async (id: string) => ((await ask("template-drafts:read", id)) as { dsl: string }).dsl;
  return {
    ...{ root, library, shop, kit, trash, trusts, toTrash, changed, shelvesChanged, gone, ask, own, project },
    /** What the draft's session in `cwd` drew. */
    keep: (id: string, dsl: string, cwd = shop) => keep(id, { dsl }, cwd),
    yours: (id: string, cwd: string) => yourSource(dir, id, (dsl, of) => sentTo(cwd, dsl, of)),
    ...{ edit, list, dslOf },
    write: (id: string, dsl: string) => ask("template-drafts:write", id, dsl),
    saveOver: (id: string) => ask("template-drafts:save-over", id),
    untold: () => untold,
    shelvesNow: async () => (await ask("templates:list")) as Shelves,
    text: (...path: string[]) => readFileSync(join(...path), "utf8"),
    /** The same profile served anew, as after a quit. */
    again: () => served(root, trusts),
  };
}

it("makes a draft from a template with its example data, and has one draft for each template", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  expect(await s.list()).toMatchObject([
    { id, asked: "", title: "Late orders by week", drawn: true, of: s.own("late-orders.kdl"), problem: null },
  ]);
  expect(await s.dslOf(id)).toBe(LATE);

  // A project's shelf takes a folder main handed out, and its template may use the macros of its kit.
  await expect(s.edit(s.project("rows.kdl"))).rejects.toThrow("isn't a folder you picked");
  await s.shelvesNow();
  const rows = await s.edit(s.project("rows.kdl"));
  expect((await s.list()).find((d) => d.id === rows)).toMatchObject({ of: s.project("rows.kdl"), problem: null });

  // Asked for again it is the same draft, with the change in it.
  await s.write(id, LATE.replace("late.", "late, and why."));
  expect(await s.edit(s.own("late-orders.kdl"))).toBe(id);
  expect(await s.dslOf(id)).toContain("and why");
  expect(await s.list()).toHaveLength(2);
  await expect(s.edit(s.own("gone.kdl"))).rejects.toThrow("There is no template `gone.kdl`");
  // The template is as it was until the draft is saved.
  expect(s.text(s.library, "late-orders.kdl")).toBe(LATE);
});

it("tells a draft in which nothing was changed or asked yet from a change", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  const untouched = async () => (await s.list())[0]?.untouched;
  expect(await untouched()).toBe(true);
  await s.write(id, LATE.replace("late.", "late, and why."));
  expect(await untouched()).toBe(false);
  await s.write(id, LATE);
  expect(await untouched()).toBe(true);
  await s.ask("template-drafts:talk", id, s.shop, "Mark the worst week");
  expect(await untouched()).toBe(false);
});

it("gives the window the macros a change may use, and none of a kit that isn't read", async () => {
  const s = served();
  const macrosOf = async (id: string) => (await s.list()).find((d) => d.id === id)?.macros;
  expect(await macrosOf(await s.edit(s.own("late-orders.kdl")))).toBeNull();
  await s.shelvesNow();
  const rows = await s.edit(s.project("rows.kdl"));
  expect(await macrosOf(rows)).toBe(MACROS);
  writeFileSync(join(s.kit, "macros.kdl"), "define {");
  expect(await macrosOf(rows)).toBeNull();
  writeFileSync(join(s.kit, "macros.kdl"), MACROS);
  delete s.trusts[s.shop];
  expect(await macrosOf(rows)).toBeNull();
});

it("has the drafts listed again when a kit's macros change", async () => {
  const s = served();
  await s.shelvesNow();
  const id = await s.edit(s.project("rows.kdl"));
  await vi.waitFor(() => expect(s.changed).toHaveBeenCalled());
  s.changed.mockClear();
  writeFileSync(join(s.kit, "macros.kdl"), MACROS.replace("order-row", "other-row"));
  await vi.waitFor(() => expect(s.changed).toHaveBeenCalled());
  expect(await s.list()).toMatchObject([{ id, problem: { message: "Unknown primitive 'order-row'" } }]);
});

it("gives a session in another folder the source without its kit's macros, and keeps them until Claude draws", async () => {
  const s = served();
  await s.shelvesNow();
  const elsewhere = join(s.root, "shop-api");
  const id = await s.edit(s.project("rows.kdl"));
  const inMessage = async (cwd: string) => String(await s.ask("template-drafts:talk", id, cwd, "Show the day"));
  expect(await inMessage(s.shop)).toContain(ROWS);
  const first = await inMessage(elsewhere);
  expect(first).not.toContain("order-row no=");
  expect(first).toContain('text "1042"');

  const mine = ROWS.replace("1042", "1043");
  await s.write(id, mine);
  expect(s.yours(id, s.shop)).toBe(mine);
  const sent = String(s.yours(id, elsewhere));
  expect(sent).toContain('text "1043"');
  // What it says once it has yours is no drawing.
  await s.keep(id, sent, elsewhere);
  expect(await s.dslOf(id)).toBe(mine);
  const drawn = sent.replace("1043", "1044");
  await s.keep(id, drawn, elsewhere);
  expect(await s.dslOf(id)).toBe(drawn);
  // A kit that isn't read gives no macros.
  await s.write(id, mine);
  delete s.trusts[s.shop];
  expect(s.yours(id, elsewhere)).toBe(mine);
});

it("has a change and the template it is of after a quit, and saves it then", async () => {
  const s = served();
  await s.shelvesNow();
  const id = await s.edit(s.project("rows.kdl"));
  await s.write(id, ROWS.replace("1042", "1043"));

  // Nobody asked for the shelves yet, so main handed out no folder since.
  const after = s.again();
  expect(await after.list()).toMatchObject([{ id, of: s.project("rows.kdl"), problem: null }]);
  expect(await after.dslOf(id)).toContain("1043");
  expect(await after.saveOver(id)).toBeNull();
  expect(s.text(s.kit, "rows.kdl")).toBe(ROWS.replace("1042", "1043"));
});

it("takes the template as it is now into a draft in which nothing was changed yet", async () => {
  const s = served();
  const file = join(s.library, "late-orders.kdl");
  const id = await s.edit(s.own("late-orders.kdl"));
  const theirs = LATE.replace("Week 12", "Week 40");
  writeFileSync(file, theirs);
  expect(await s.edit(s.own("late-orders.kdl"))).toBe(id);
  expect(await s.dslOf(id)).toBe(theirs);
  await s.write(id, theirs.replace("Week 40", "Week 41"));
  // With a change of yours in it, yours stays.
  writeFileSync(file, LATE);
  await s.edit(s.own("late-orders.kdl"));
  expect(await s.dslOf(id)).toContain("Week 41");
  writeFileSync(file, theirs);
  expect(await s.saveOver(id)).toBeNull();
  expect(readFileSync(file, "utf8")).toContain("Week 41");
});

it("saves a draft in place of its template, with what that held in the trash, and removes the draft", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  const next = LATE.replace("Week 12", "Week 13");
  await s.write(id, next);
  expect(await s.saveOver(id)).toBeNull();
  expect(s.text(s.library, "late-orders.kdl")).toBe(next);
  expect(readdirSync(s.trash)).toEqual(["late-orders.kdl"]);
  expect(s.text(s.trash, "late-orders.kdl")).toBe(LATE);
  expect(s.toTrash).toHaveBeenCalledOnce();
  expect(await s.list()).toEqual([]);
  expect(s.gone).toHaveBeenCalledExactlyOnceWith(id);
  expect(s.shelvesChanged).toHaveBeenCalled();
  // The copy for the trash was made in the profile, and nothing of it is left there.
  expect(readdirSync(s.root).filter((name) => name.startsWith("template-"))).toEqual(["template-drafts"]);

  // A draft of a new template has none to take the place of.
  const fresh = String(await s.ask("template-drafts:start", "How does an order ship?"));
  await s.write(fresh, LATE);
  await expect(s.saveOver(fresh)).rejects.toThrow("This draft changes no template");
});

it("leaves a template someone changed outside since, and says what it holds now, until saved over that version", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, LATE.replace("Week 12", "Week 13"));
  const theirs = LATE.replace("Week 12", "Week 40");
  writeFileSync(join(s.library, "late-orders.kdl"), theirs);
  expect(await s.saveOver(id)).toBe(theirs);
  // MoonVane's own rename doesn't make that change one the draft knows of.
  await s.ask("templates:rename", s.own("late-orders.kdl"), "Late weeks");
  const renamed = String(await s.saveOver(id));
  expect(renamed).toContain("Week 40");
  expect(s.text(s.library, "late-weeks.kdl")).toContain("Week 40");
  expect(await s.dslOf(id)).toContain("Week 13");
  expect(s.toTrash).not.toHaveBeenCalled();
  expect(s.gone).not.toHaveBeenCalled();
  // A third change before keeping yours is still refused, with the newest content returned.
  const newer = renamed.replace("Week 40", "Week 41");
  writeFileSync(join(s.library, "late-weeks.kdl"), newer);
  expect(await s.ask("template-drafts:save-over", id, renamed)).toBe(newer);
  expect(s.toTrash).not.toHaveBeenCalled();
  // Confirming over that newest version moves it to the trash and saves your draft.
  expect(await s.ask("template-drafts:save-over", id, newer)).toBeNull();
  expect(s.text(s.library, "late-weeks.kdl")).toContain("Week 13");
  expect(s.text(s.trash, "late-weeks.kdl")).toContain("Week 41");
  expect(s.gone).toHaveBeenCalledExactlyOnceWith(id);
});

it("refuses a draft with a mistake, with its line, and one whose old content can't be kept", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, 'surface "late" title="Late" {\n  nonsense "y"\n}');
  await expect(s.saveOver(id)).rejects.toThrow(
    "The template stays as it is until this is right. Line 2, column 3: Unknown primitive 'nonsense'",
  );
  // A project's macros are for its own templates.
  await s.write(id, ROWS);
  await expect(s.saveOver(id)).rejects.toThrow("order-row");
  await s.write(id, "");
  await expect(s.saveOver(id)).rejects.toThrow("The template stays as it is until this is right");

  await s.write(id, LATE.replace("Week 12", "Week 13"));
  s.toTrash.mockRejectedValueOnce(new Error("The trash is full"));
  await expect(s.saveOver(id)).rejects.toThrow("The trash is full");
  expect(s.text(s.library, "late-orders.kdl")).toBe(LATE);
  expect(readdirSync(s.trash)).toEqual([]);
  expect(readdirSync(s.root).filter((name) => name.startsWith("template-"))).toEqual(["template-drafts"]);
  expect(await s.list()).toMatchObject([{ id, problem: null }]);
});

it("goes on with its template when MoonVane renames, describes or moves that", async () => {
  const s = served();
  await s.shelvesNow();
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, LATE.replace("Week 12", "Week 13"));
  s.changed.mockClear();

  expect(await s.ask("templates:rename", s.own("late-orders.kdl"), "Late weeks")).toBe("late-weeks.kdl");
  expect(await s.list()).toMatchObject([{ id, of: s.own("late-weeks.kdl") }]);
  await s.ask("templates:describe", s.own("late-weeks.kdl"), "When a week ran late.");
  await s.ask("templates:move", s.own("late-weeks.kdl"), { shelf: "project", folder: s.shop });
  expect(await s.list()).toMatchObject([{ id, of: s.project("late-weeks.kdl") }]);
  expect(s.changed).toHaveBeenCalledTimes(3);
  // It is still the one draft of that template, and the new name and use are in it too.
  expect(await s.edit(s.project("late-weeks.kdl"))).toBe(id);
  expect(await s.saveOver(id)).toBeNull();
  expect(s.text(s.kit, "late-weeks.kdl")).toBe(
    LATE.replace("Late orders by week", "Late weeks")
      .replace("To see which weeks ran late.", "When a week ran late.")
      .replace("Week 12", "Week 13"),
  );
});

it("says that the template is renamed when only its draft couldn't go on with it", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  // The draft's file can't be written: a folder stands where it is written first.
  mkdirSync(join(s.root, "template-drafts", `${id}.json.tmp`));
  await expect(s.ask("templates:rename", s.own("late-orders.kdl"), "Late weeks")).rejects.toThrow(
    "The template is changed, but the draft of a change to it couldn't go on with it",
  );
  expect(readdirSync(s.library)).toEqual(["late-weeks.kdl"]);
  expect(s.untold()).toEqual([join(s.library, "late-weeks.kdl")]);
});

it("keeps the name and the use you gave in the draft when MoonVane changes the other one in the template", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, LATE.replace("Late orders by week", "Which weeks ran late"));
  await s.ask("templates:describe", s.own("late-orders.kdl"), "When a week ran late.");
  expect(await s.dslOf(id)).toBe(
    LATE.replace("Late orders by week", "Which weeks ran late").replace(
      "To see which weeks ran late.",
      "When a week ran late.",
    ),
  );
});

it("keeps the draft of a template that is deleted, which can then be saved as a new one", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, LATE.replace("Week 12", "Week 13"));
  await s.ask("templates:delete", s.own("late-orders.kdl"));
  await expect(s.saveOver(id)).rejects.toThrow("There is no template `late-orders.kdl`");
  // There again by that name, as after Update in the sheet that saves a surface, it is what the draft changes, and newer.
  writeFileSync(join(s.library, "late-orders.kdl"), ROWS);
  expect(await s.edit(s.own("late-orders.kdl"))).toBe(id);
  expect(await s.saveOver(id)).toBe(ROWS);
  rmSync(join(s.library, "late-orders.kdl"));
  await s.ask("template-drafts:save", id, null, { name: "Late weeks", when: null, shelf: "own" });
  expect(s.text(s.library, "late-weeks.kdl")).toContain("Week 13");

  // Deleted outside MoonVane, its file is gone when the draft is saved.
  await s.shelvesNow();
  const rows = await s.edit(s.project("rows.kdl"));
  rmSync(join(s.kit, "rows.kdl"));
  await expect(s.saveOver(rows)).rejects.toThrow("There is no template `rows.kdl`");
  expect(await s.list()).toMatchObject([{ id: rows }]);
});

it("reads and writes nothing of a project you no longer trust, and keeps the draft", async () => {
  const s = served();
  await s.shelvesNow();
  const id = await s.edit(s.project("rows.kdl"));
  await s.write(id, ROWS.replace("1042", "1043"));
  delete s.trusts[s.shop];
  await expect(s.saveOver(id)).rejects.toThrow(/trust/);
  await expect(s.edit(s.project("rows.kdl"))).rejects.toThrow(/trust/);
  expect(s.text(s.kit, "rows.kdl")).toBe(ROWS);
  // It still lists, so that it can be deleted, and says why it can't be saved there.
  expect(await s.list()).toMatchObject([
    { id, of: s.project("rows.kdl"), problem: { message: expect.stringMatching(/trust/) } },
  ]);
});

it("keeps a file's Windows line endings when the draft was written in a text field", async () => {
  const s = served();
  writeFileSync(join(s.library, "late-orders.kdl"), LATE.replaceAll("\n", "\r\n"));
  const id = await s.edit(s.own("late-orders.kdl"));
  await s.write(id, LATE.replace("Week 12", "Week 13"));
  expect(await s.saveOver(id)).toBeNull();
  expect(s.text(s.library, "late-orders.kdl")).toBe(LATE.replace("Week 12", "Week 13").replaceAll("\n", "\r\n"));
});

it("begins its talk with the template and what you ask for, and keeps its name when Claude draws it again", async () => {
  const s = served();
  const id = await s.edit(s.own("late-orders.kdl"));
  await expect(s.ask("template-drafts:talk", id, s.shop)).rejects.toThrow("Say first what Claude should change");
  const first = String(await s.ask("template-drafts:talk", id, s.shop, "Show the reason too"));
  expect(first).toContain("a template I have already, “Late orders by week”");
  expect(first).toContain(`\`\`\`kdl\n${LATE}\`\`\``);
  expect(first.endsWith("\n\nShow the reason too")).toBe(true);
  expect(await s.list()).toMatchObject([{ id, asked: "Show the reason too" }]);

  // The session gives back the surface and its data, and no other comment line.
  const drawn = `${DATA}\nsurface "late" title="Late" {\n  text $data.note\n  text "Why"\n}\n`;
  await s.keep(id, drawn);
  expect(await s.dslOf(id)).toBe(`# template: Late orders by week\n# when: To see which weeks ran late.\n${drawn}`);

  // A new one's first talk is what you asked for, and has the source along once something is drawn.
  const fresh = String(await s.ask("template-drafts:start", "How does an order ship?"));
  expect(await s.ask("template-drafts:talk", fresh, s.shop)).toBe("How does an order ship?");
  await s.write(fresh, drawn);
  const later = String(await s.ask("template-drafts:talk", fresh, s.shop));
  expect(later).toContain("This is the draft of the template so far.");
  expect(later).not.toContain("a template I have already");
  await s.write(fresh, `${drawn}# ${"a".repeat(20_000)}`);
  await expect(s.ask("template-drafts:talk", fresh, s.shop)).rejects.toThrow("too large for one message");
});
