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
import { afterEach, expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { serveTemplates } from "../../../src/main/templates/serve-templates.js";
import { dropDraft, startDraft } from "../../../src/main/templates/template-drafts.js";
import { TemplateUses } from "../../../src/main/templates/template-uses.js";
import type { Shelves } from "../../../src/shared/templates.js";

const LATE =
  '# template: Late orders by week\n# when: To see which weeks ran late.\nsurface "late" title="Late" { text "Hi" }';
const SHIPS = 'surface "ships" title="How an order ships" { text "Packed, then sent" }';

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

/** A profile with a shelf of your own, and two projects with a kit: a shop you trusted for good, and a blog you didn't. */
function served() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "mv-templates-")));
  const [library, shop, blog, plain] = [
    join(root, "library"),
    join(root, "shop"),
    join(root, "blog"),
    join(root, "plain"),
  ];
  for (const dir of [library, join(shop, ".moonvane/surfaces"), join(blog, ".moonvane/surfaces"), plain])
    mkdirSync(dir, { recursive: true });
  writeFileSync(join(library, "ships.kdl"), SHIPS);
  writeFileSync(join(shop, ".moonvane/surfaces/late-orders.kdl"), LATE);
  writeFileSync(join(shop, ".moonvane/surfaces/broken.kdl"), 'surface "x" title="X" {\n  nonsense "y"\n}');
  writeFileSync(join(blog, ".moonvane/surfaces/posts.kdl"), SHIPS);
  const known = new KnownFolders(() => []);
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const changed = vi.fn();
  const settings: { trusted: Record<string, string>; untold: string[] } = {
    trusted: { [shop]: trustFingerprint(shop) },
    untold: [join(shop, ".moonvane/surfaces/broken.kdl")],
  };
  const trash = join(root, "trash");
  mkdirSync(trash);
  let saving = Promise.resolve();
  const uses = new TemplateUses(join(root, "template-uses.json"));
  const drafts = join(root, "template-drafts");
  const { close, draftsChanged } = serveTemplates({
    handle: (channel, answer) => void handlers.set(channel, answer),
    library,
    projects: async () => [shop, blog, plain],
    worktrees: join(root, "worktrees"),
    trusted: () => settings.trusted,
    keepTrust: async (held) => {
      for (const { key, now } of held) settings.trusted[key] = now;
    },
    untold: () => settings.untold,
    // As the settings do it: each change in its turn, from the list as it is then, after a write that takes a moment.
    changeUntold: (change) => {
      const done = saving.then(() => void (settings.untold = change(settings.untold)));
      saving = done;
      return done;
    },
    uses,
    // Electron's trash is the one thing here that isn't the real one: a folder stands in for it.
    trash: async (path) => renameSync(path, join(trash, basename(path))),
    folder: (cwd) => known.check(cwd, root),
    hand: (folders) => known.hand(folders),
    drafts: { dir: drafts, changed: () => undefined },
    changed,
    failed: (err) => {
      throw err;
    },
  });
  closing.push(close, () => rmSync(root, { recursive: true, force: true }));
  const ask = async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(...args);
  const list = async () => (await ask("templates:list")) as Shelves;
  return { root, library, shop, blog, plain, trash, settings, uses, changed, drafts, draftsChanged, ask, list };
}

it("lists your own shelf and each project's, and reads nothing of a kit you haven't trusted", async () => {
  const { shop, blog, plain, list } = served();
  const { own, ownProblem, projects } = await list();
  expect(ownProblem).toBeNull();
  expect(own).toEqual([
    {
      file: "ships.kdl",
      name: "How an order ships",
      when: null,
      told: true,
      changed: expect.any(Number),
      used: null,
      problem: null,
    },
  ]);
  expect(
    projects.map((p) => [p.folder, p.trusted, p.templates.map((t) => [t.file, t.name, t.told, t.problem])]),
  ).toEqual([
    [
      shop,
      true,
      [
        ["broken.kdl", "X", false, { message: "Unknown primitive 'nonsense'", line: 2, col: 3 }],
        ["late-orders.kdl", "Late orders by week", true, null],
      ],
    ],
    [blog, false, []],
    // Without a kit there is nothing to read, and so nothing to trust.
    [plain, true, []],
  ]);
});

it("stops reading a kit once the project's settings are no longer the ones you trusted", async () => {
  const { shop, list } = served();
  mkdirSync(join(shop, ".claude"));
  writeFileSync(join(shop, ".claude/settings.json"), '{"hooks":{}}');
  expect((await list()).projects[0]).toMatchObject({ folder: shop, trusted: false, templates: [] });
});

it("reads one template's source, only from a shelf that is read and a folder main handed out", async () => {
  const { shop, blog, ask, list } = served();
  expect(await ask("templates:read", { shelf: "own", file: "ships.kdl" })).toBe(SHIPS);
  const late = { shelf: "project", folder: shop, file: "late-orders.kdl" };
  await expect(ask("templates:read", late)).rejects.toThrow("isn't a folder you picked");
  await list();
  expect(await ask("templates:read", late)).toBe(LATE);
  await expect(ask("templates:read", { shelf: "project", folder: blog, file: "posts.kdl" })).rejects.toThrow(
    "only once you trust its project settings",
  );
  await expect(
    ask("templates:read", { shelf: "own", file: "../shop/.moonvane/surfaces/late-orders.kdl" }),
  ).rejects.toThrow("There is no template");
  await expect(ask("templates:read", { shelf: "own", file: "gone.kdl" })).rejects.toThrow("There is no template");
  await expect(ask("templates:read", { shelf: "shared", file: "ships.kdl" })).rejects.toThrow(
    "a project's shelf or your own",
  );
  await expect(ask("templates:read", "ships.kdl")).rejects.toThrow("by its shelf and its file");
});

it("reads a project's template for a session elsewhere without the macros of the kit, by the same trust", async () => {
  const { shop, blog, settings, ask, list } = served();
  const macros = 'define "note" params=["says"] { text $param.says }';
  const uses = '# template: Orders\nsurface "orders" title="Orders" { note says="Two late" }';
  for (const folder of [shop, blog]) {
    writeFileSync(join(folder, ".moonvane/surfaces/macros.kdl"), macros);
    writeFileSync(join(folder, ".moonvane/surfaces/orders.kdl"), uses);
  }
  settings.trusted[shop] = trustFingerprint(shop);
  await list();
  const orders = { shelf: "project", folder: shop, file: "orders.kdl" };
  expect(await ask("templates:read", orders)).toBe(uses);
  const alone = await ask("templates:read", orders, true);
  expect(alone).toMatch(/^# template: Orders\nsurface "orders" title="Orders" \{\s*text "Two late"[^{}]*\}/);
  expect(await ask("templates:read", { shelf: "own", file: "ships.kdl" }, true)).toBe(SHIPS);
  await expect(ask("templates:read", { ...orders, folder: blog }, true)).rejects.toThrow(
    "only once you trust its project settings",
  );
});

it("says whether there is a draft, and has the window list again for the first one and after the last", async () => {
  const { drafts, draftsChanged, changed, list } = served();
  expect(await list()).not.toHaveProperty("hasDrafts");
  const first = startDraft(drafts, "Orders by week");
  draftsChanged();
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect((await list()).hasDrafts).toBe(true);
  const second = startDraft(drafts, "Refunds");
  dropDraft(drafts, first);
  draftsChanged();
  await new Promise((done) => setTimeout(done, 300));
  expect(changed).toHaveBeenCalledTimes(1);
  dropDraft(drafts, second);
  draftsChanged();
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  expect(await list()).not.toHaveProperty("hasDrafts");
  // Drafts that can't be read keep nobody from the templates, and the Library says what is wrong.
  rmSync(drafts, { recursive: true, force: true });
  writeFileSync(drafts, "no folder");
  expect(await list()).toMatchObject({ hasDrafts: true, own: [{ file: "ships.kdl" }] });
});

it("tells the window when the files of a listed shelf change outside MoonVane", async () => {
  const { library, shop, blog, changed, list } = served();
  await list();
  writeFileSync(join(library, "returns.kdl"), SHIPS);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  expect((await list()).own.map((t) => t.file)).toEqual(["returns.kdl", "ships.kdl"]);
  changed.mockClear();
  writeFileSync(join(shop, ".moonvane/surfaces/late-orders.kdl"), `${LATE}\n`);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  // What one save does to a file has been told by now. A kit that isn't read isn't followed either.
  await new Promise((done) => setTimeout(done, 300));
  changed.mockClear();
  writeFileSync(join(blog, ".moonvane/surfaces/posts.kdl"), LATE);
  await new Promise((done) => setTimeout(done, 300));
  expect(changed).not.toHaveBeenCalled();
});

it("renames, describes and copies a template, and carries along what Claude isn't told of", async () => {
  const { library, shop, settings, changed, ask, list } = served();
  await list();
  const kit = join(shop, ".moonvane/surfaces");
  const broken = { shelf: "project", folder: shop, file: "broken.kdl" };
  expect(await ask("templates:rename", broken, "Returns by reason")).toBe("returns-by-reason.kdl");
  expect(settings.untold).toEqual([join(kit, "returns-by-reason.kdl")]);
  expect(readFileSync(join(kit, "returns-by-reason.kdl"), "utf8")).toMatch(
    /^# template: Returns by reason\nsurface "x"/,
  );

  const ships = { shelf: "own", file: "ships.kdl" };
  await ask("templates:describe", ships, "To explain shipping.");
  expect(await ask("templates:duplicate", ships, "How a return ships")).toBe("how-a-return-ships.kdl");
  await ask("templates:describe", ships, null);
  expect((await list()).own.map((t) => [t.file, t.name, t.when, t.told])).toEqual([
    ["how-a-return-ships.kdl", "How a return ships", "To explain shipping.", true],
    ["ships.kdl", "How an order ships", null, true],
  ]);
  expect(readFileSync(join(library, "ships.kdl"), "utf8")).toBe(SHIPS);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  await expect(ask("templates:rename", ships, 7)).rejects.toThrow("A template's name must be text");
  await expect(ask("templates:describe", ships, 7)).rejects.toThrow("What a template is for must be text");
});

it("moves a template between the shelves without writing over one, and deletes into the trash", async () => {
  const { library, shop, blog, plain, trash, settings, ask, list } = served();
  await list();
  const kit = join(shop, ".moonvane/surfaces");
  writeFileSync(join(kit, "ships.kdl"), "theirs");
  const ships = { shelf: "own", file: "ships.kdl" };
  await ask("templates:tell", ships, false);
  expect(settings.untold).toContain(join(library, "ships.kdl"));
  expect(await ask("templates:move", ships, { shelf: "project", folder: shop })).toBe("ships-2.kdl");
  expect([readFileSync(join(kit, "ships.kdl"), "utf8"), readFileSync(join(kit, "ships-2.kdl"), "utf8")]).toEqual([
    "theirs",
    SHIPS,
  ]);
  expect(readdirSync(library)).toEqual([]);
  expect(settings.untold).toContain(join(kit, "ships-2.kdl"));
  expect(settings.untold).not.toContain(join(library, "ships.kdl"));

  const moved = { shelf: "project", folder: shop, file: "ships-2.kdl" };
  await ask("templates:tell", moved, true);
  expect(settings.untold).toEqual([join(kit, "broken.kdl")]);
  await expect(ask("templates:move", moved, { shelf: "project", folder: shop })).rejects.toThrow(
    "on that shelf already",
  );
  // To a project without a kit yet: writing there needs no trust, as Save as template needs none.
  expect(await ask("templates:move", moved, { shelf: "project", folder: plain })).toBe("ships-2.kdl");
  expect(readFileSync(join(plain, ".moonvane/surfaces/ships-2.kdl"), "utf8")).toBe(SHIPS);
  await expect(
    ask("templates:move", { shelf: "project", folder: blog, file: "posts.kdl" }, { shelf: "own" }),
  ).rejects.toThrow("only once you trust its project settings");

  await ask("templates:delete", { shelf: "project", folder: shop, file: "broken.kdl" });
  expect(readdirSync(trash)).toEqual(["broken.kdl"]);
  expect(readdirSync(kit).sort()).toEqual(["late-orders.kdl", "ships.kdl"]);
  expect(settings.untold).toEqual([]);
});

it("goes on reading a project you trusted for good when a template you moved there makes its kit", async () => {
  const { plain, settings, ask, list } = served();
  writeFileSync(join(plain, "CLAUDE.md"), "Small commits.");
  settings.trusted[plain] = trustFingerprint(plain);
  await list();
  await ask("templates:move", { shelf: "own", file: "ships.kdl" }, { shelf: "project", folder: plain });
  expect((await list()).projects[2]).toMatchObject({
    folder: plain,
    trusted: true,
    templates: [{ name: "How an order ships" }],
  });
});

it("keeps both choices when you turn two templates off at once", async () => {
  const { library, shop, settings, ask, list } = served();
  await list();
  const kit = join(shop, ".moonvane/surfaces");
  await Promise.all([
    ask("templates:tell", { shelf: "own", file: "ships.kdl" }, false),
    ask("templates:tell", { shelf: "project", folder: shop, file: "late-orders.kdl" }, false),
  ]);
  expect(settings.untold).toEqual([join(kit, "broken.kdl"), join(library, "ships.kdl"), join(kit, "late-orders.kdl")]);
});

it("records when a template was last used, outside its file, and keeps that through a rename and a move", async () => {
  const { root, library, shop, uses, changed, ask, list } = served();
  await list();
  const kit = join(shop, ".moonvane/surfaces");
  const late = { shelf: "project", folder: shop, file: "late-orders.kdl" };
  const before = Date.now();
  await ask("templates:used", late);
  expect((await list()).projects[0]?.templates.map((t) => [t.file, t.used === null])).toEqual([
    ["broken.kdl", true],
    ["late-orders.kdl", false],
  ]);
  const at = uses.now()[join(kit, "late-orders.kdl")] ?? 0;
  expect(at).toBeGreaterThanOrEqual(before);
  // Using a project's template changes nothing in its repository.
  expect(readFileSync(join(kit, "late-orders.kdl"), "utf8")).toBe(LATE);
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());

  await ask("templates:rename", late, "Late orders by month");
  expect(uses.now()).toEqual({ [join(kit, "late-orders-by-month.kdl")]: at });
  await ask("templates:move", { ...late, file: "late-orders-by-month.kdl" }, { shelf: "own" });
  expect(uses.now()).toEqual({ [join(library, "late-orders-by-month.kdl")]: at });
  expect((await list()).own.map((t) => [t.file, t.used])).toEqual([
    ["late-orders-by-month.kdl", at],
    ["ships.kdl", null],
  ]);
  // A copy was never used, and what is kept is there after a restart.
  await ask("templates:duplicate", { shelf: "own", file: "late-orders-by-month.kdl" }, "Late orders by day");
  const again = new TemplateUses(join(root, "template-uses.json"));
  again.load();
  expect(again.now()).toEqual({ [join(library, "late-orders-by-month.kdl")]: at });
  await ask("templates:delete", { shelf: "own", file: "late-orders-by-month.kdl" });
  expect(uses.now()).toEqual({});
  await expect(ask("templates:used", { shelf: "own", file: "gone.kdl" })).rejects.toThrow("There is no template");
});

it("says so when the record of last use holds something else, and reads none yet as never used", () => {
  const { root } = served();
  const uses = new TemplateUses(join(root, "none-yet.json"));
  uses.load();
  expect(uses.now()).toEqual({});
  writeFileSync(join(root, "odd.json"), '{"/profile/library/ships.kdl":"yesterday"}');
  expect(() => new TemplateUses(join(root, "odd.json")).load()).toThrow("holds no templates and times");
});

it("refuses a change to a file that is gone, to a folder it never handed out, and to anything but a template", async () => {
  const { library, shop, trash, settings, ask, list } = served();
  const late = { shelf: "project", folder: shop, file: "late-orders.kdl" };
  const changes = [
    ["templates:rename", "Returns"],
    ["templates:describe", "Never"],
    ["templates:duplicate", "Returns"],
    ["templates:move", { shelf: "project", folder: shop }],
    ["templates:delete", undefined],
    ["templates:tell", false],
    ["templates:used", undefined],
  ] as const;
  for (const [channel, arg] of changes)
    await expect(ask(channel, late, arg)).rejects.toThrow("isn't a folder you picked");
  await list();
  for (const [channel, arg] of changes) {
    await expect(ask(channel, { shelf: "own", file: "gone.kdl" }, arg)).rejects.toThrow(
      "There is no template `gone.kdl`",
    );
    await expect(
      ask(channel, { shelf: "own", file: "../shop/.moonvane/surfaces/late-orders.kdl" }, arg),
    ).rejects.toThrow("There is no template");
  }
  await expect(ask("templates:move", late, { shelf: "project", folder: trash })).rejects.toThrow(
    "isn't a folder you picked",
  );
  await expect(ask("templates:tell", late, "no")).rejects.toThrow("is told of a template, or isn't");
  // A kit's tokens and macros are `.kdl` files beside the templates, and none of them.
  const tokens = join(shop, ".moonvane/surfaces/tokens.kdl");
  writeFileSync(tokens, 'token "late" "#c00"');
  for (const [channel, arg] of [...changes, ["templates:read", undefined] as const])
    await expect(ask(channel, { shelf: "project", folder: shop, file: "tokens.kdl" }, arg)).rejects.toThrow(
      "There is no template `tokens.kdl`",
    );
  expect(readFileSync(tokens, "utf8")).toBe('token "late" "#c00"');
  expect(readFileSync(join(shop, ".moonvane/surfaces/late-orders.kdl"), "utf8")).toBe(LATE);
  expect([readdirSync(library), readdirSync(trash)]).toEqual([["ships.kdl"], []]);
  expect(settings.untold).toEqual([join(shop, ".moonvane/surfaces/broken.kdl")]);
});
