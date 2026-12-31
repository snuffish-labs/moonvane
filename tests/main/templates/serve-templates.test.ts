import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trustFingerprint } from "@moonvane/core/folder-settings";
import { afterEach, expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { serveTemplates } from "../../../src/main/templates/serve-templates.js";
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
  const settings = {
    trusted: { [shop]: trustFingerprint(shop) },
    untold: [join(shop, ".moonvane/surfaces/broken.kdl")],
  };
  const { close } = serveTemplates({
    handle: (channel, answer) => void handlers.set(channel, answer),
    library,
    projects: async () => [shop, blog, plain],
    trusted: () => settings.trusted,
    untold: () => settings.untold,
    folder: (cwd) => known.check(cwd, root),
    hand: (folders) => known.hand(folders),
    changed,
    failed: (err) => {
      throw err;
    },
  });
  closing.push(close, () => rmSync(root, { recursive: true, force: true }));
  const ask = async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(...args);
  return { library, shop, blog, plain, changed, ask, list: async () => (await ask("templates:list")) as Shelves };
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
