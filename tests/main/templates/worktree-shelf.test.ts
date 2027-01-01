import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { trustFingerprint } from "@moonvane/core/folder-settings";
import { saveTemplate } from "@moonvane/core/surface-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { serveTemplateDrafts } from "../../../src/main/templates/serve-template-drafts.js";
import { serveTemplates } from "../../../src/main/templates/serve-templates.js";
import { TemplateUses } from "../../../src/main/templates/template-uses.js";
import { keepingTrust, kitOf, templateArgs } from "../../../src/main/templates/templates.js";
import type { Shelves, WorktreeShelf } from "../../../src/shared/templates.js";

// Each test makes a repository and a worktree with git, which passes vitest's own five seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const surface = (name: string, text = "Hi") => `# template: ${name}\nsurface "s" title="S" { text "${text}" }`;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });

let root = "";
let shop = "";
/** The folders you worked in. */
let projects: string[];
let trash = "";
let trusted: Record<string, string>;
let untold: string[];
let uses: TemplateUses;
let changed: ReturnType<typeof vi.fn<() => void>>;
let close: () => void;
let dirOf: Parameters<typeof serveTemplateDrafts>[0]["shelves"]["dirOf"];
let ask: (channel: string, ...args: unknown[]) => Promise<unknown>;

const put = (folder: string, file: string, text: string) => {
  mkdirSync(kitOf(folder), { recursive: true });
  writeFileSync(join(kitOf(folder), file), text);
};
const commit = (folder: string) => {
  git(folder, "add", ".");
  git(folder, "commit", "-qm", "Change");
};
/** A worktree MoonVane makes of the shop as it is committed now, on the branch `late-orders`. */
const worktree = async () => {
  const [made] = await new Worktrees(join(root, "worktrees")).make(
    [{ name: "Late orders", branch: "late-orders", folder: shop }],
    () => undefined,
  );
  if (!made) throw new Error("No worktree was made");
  return made.folder;
};
const list = async (cwd?: string) => (await ask("templates:list", cwd)) as Shelves;
const its = async (cwd: string): Promise<WorktreeShelf> => {
  const { worktree: shelf } = await list(cwd);
  if (!shelf) throw new Error("The list has no worktree's shelf");
  return shelf;
};
const files = (shelf: { templates: { file: string }[] }) => shelf.templates.map((t) => t.file);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "mv-worktree-shelf-")));
  shop = join(root, "code", "shop-web");
  trash = join(root, "trash");
  for (const dir of [shop, trash, join(root, "library")]) mkdirSync(dir, { recursive: true });
  git(shop, "init", "-q", "-b", "main");
  writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{}}');
  put(shop, "ships.kdl", surface("How an order ships"));
  put(shop, "slowest.kdl", surface("Slowest pages"));
  commit(shop);
  trusted = { [shop]: trustFingerprint(shop) };
  untold = [];
  projects = [shop];
  uses = new TemplateUses(join(root, "template-uses.json"));
  changed = vi.fn<() => void>();
  const known = new KnownFolders(() => []);
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  ask = async (channel, ...args) => handlers.get(channel)?.(...args);
  const handle = (channel: string, answer: (...args: unknown[]) => unknown) => void handlers.set(channel, answer);
  const drafts = { dir: join(root, "template-drafts"), changed: () => undefined };
  // Electron's trash is the one thing here that isn't the real one: a folder stands in for it.
  const toTrash = async (path: string) => renameSync(path, join(trash, basename(path)));
  ({ close, dirOf } = serveTemplates({
    handle,
    library: join(root, "library"),
    projects: async () => projects,
    worktrees: join(root, "worktrees"),
    trusted: () => trusted,
    keepTrust: async () => undefined,
    untold: () => untold,
    changeUntold: async (change) => void (untold = change(untold)),
    uses,
    trash: toTrash,
    drafts,
    // Main has handed out whatever is under `root`, as it does the folders of its sessions.
    folder: (cwd) => {
      known.hand([String(cwd)]);
      return known.check(cwd, root);
    },
    hand: () => undefined,
    changed,
    failed: (err) => {
      throw err;
    },
  }));
  serveTemplateDrafts({
    handle,
    ...drafts,
    trash: toTrash,
    save: async () => "",
    talk: async () => "",
    sourceFor: (_cwd, dsl) => dsl,
    gone: () => undefined,
    edited: () => undefined,
    shelves: { library: join(root, "library"), dirOf, hand: () => undefined, changed },
  });
});
afterEach(() => {
  close();
  rmSync(root, { recursive: true, force: true });
});

describe("the shelf of a worktree MoonVane made", () => {
  it("has what the worktree has, and says which of it the repository's folder has the same", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    put(tree, "slowest.kdl", surface("Slowest pages", "With the code behind them"));
    const shelf = await its(tree);
    expect(files(shelf)).toEqual(["late.kdl", "ships.kdl", "slowest.kdl"]);
    expect(shelf).toMatchObject({ folder: tree, trusted: true, repository: shop, checkout: shop });
    // One that says something else there is the worktree's own.
    expect(shelf.shared).toEqual(["ships.kdl"]);
    expect(shelf.branch).toBe("late-orders");
    // The repository's shelf is as its folder is: nothing was saved there.
    expect((await list(tree)).projects.map(files)).toEqual([["ships.kdl", "slowest.kdl"]]);
    // Merged and there, it is the same in both.
    commit(tree);
    git(shop, "merge", "-q", "late-orders");
    expect((await its(tree)).shared).toEqual(["late.kdl", "ships.kdl", "slowest.kdl"]);
  });

  it("says which the branch left alone while the repository changed or deleted them: no merge brings those", async () => {
    put(shop, "refunds.kdl", surface("Refund reasons"));
    put(shop, "map.kdl", surface("Store map"));
    commit(shop);
    const tree = await worktree();
    put(shop, "slowest.kdl", surface("Slowest pages", "With the code behind them"));
    put(shop, "ships.kdl", surface("How an order ships", "Sent"));
    put(shop, "map.kdl", 'surface "map" title="Store map" { nothing }');
    git(shop, "rm", "-qf", ".moonvane/surfaces/refunds.kdl");
    commit(shop);
    // Not committed there yet, and still the branch's own.
    put(tree, "ships.kdl", surface("How an order ships", "Packed"));
    put(tree, "late.kdl", surface("Late orders by week"));
    // The repository's map has a mistake, so the worktree's isn't behind it.
    expect(await its(tree)).toMatchObject({ shared: [], behind: ["refunds.kdl", "slowest.kdl"] });
    commit(tree);
    expect((await its(tree)).behind).toEqual(["refunds.kdl", "slowest.kdl"]);
  });

  it("has nothing behind on a branch that shares no commit with the repository", async () => {
    const tree = await worktree();
    git(tree, "checkout", "-q", "--orphan", "anew");
    put(shop, "ships.kdl", surface("How an order ships", "Sent"));
    expect(await its(tree)).toMatchObject({ branch: "anew", shared: ["slowest.kdl"], behind: [] });
    // Nor when the repository's folder is on one, which has no commit at all yet.
    git(tree, "checkout", "-q", "late-orders");
    git(shop, "checkout", "-q", "--orphan", "fresh");
    expect(await its(tree)).toMatchObject({ shared: ["slowest.kdl"], behind: [] });
  });

  it("counts one that only its own macros mend as the worktree's own, though both files say the same", async () => {
    put(shop, "ships.kdl", '# template: How an order ships\nsurface "s" title="S" { orderCard name="An order" }');
    commit(shop);
    const tree = await worktree();
    expect((await its(tree)).shared).toEqual(["slowest.kdl"]);
    put(tree, "macros.kdl", 'define "orderCard" params=["name"] { text $param.name }');
    const shelf = await its(tree);
    expect(shelf.templates.map((t) => t.problem)).toEqual([null, null]);
    expect(shelf.shared).toEqual(["slowest.kdl"]);
  });

  it("comes only for such a worktree: not for the repository, a worktree of yours, or a list that names none", async () => {
    const yours = join(root, "code", "yours");
    git(shop, "worktree", "add", "-q", yours);
    for (const cwd of [undefined, shop, yours, join(root, "gone")])
      expect([cwd, (await list(cwd)).worktree]).toEqual([cwd, undefined]);
  });

  it("names the branch as it is now: renamed, and none on a detached HEAD", async () => {
    const tree = await worktree();
    await list(tree);
    changed.mockClear();
    git(tree, "branch", "-m", "slow-weeks");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect((await its(tree)).branch).toBe("slow-weeks");
    git(tree, "checkout", "-q", "--detach");
    expect((await its(tree)).branch).toBeNull();
  });

  it("is none once the repository's folder is gone, and nothing of the worktree is read then", async () => {
    const tree = await worktree();
    const ships = { shelf: "project", folder: tree, file: "ships.kdl" };
    expect(await ask("templates:read", ships)).toContain("How an order ships");
    renameSync(shop, `${shop}-moved`);
    expect((await list(tree)).worktree).toBeUndefined();
    await expect(ask("templates:read", ships)).rejects.toThrow("only once you trust its project settings");
  });

  it("lists the other shelves for a folder in it that the repository lacks, or that is gone", async () => {
    const tree = await worktree();
    put(join(tree, "packages", "new"), "late.kdl", surface("Late orders by week"));
    for (const cwd of [join(tree, "packages", "new"), join(tree, "packages", "gone")]) {
      const listed = await list(cwd);
      expect(listed.worktree).toBeUndefined();
      expect(listed.projects.map(files)).toEqual([["ships.kdl", "slowest.kdl"]]);
    }
  });

  it("hears of what is pulled into the repository after another list, though no session made it a project", async () => {
    const tree = await worktree();
    projects = [];
    await list(tree);
    await list();
    changed.mockClear();
    put(shop, "late.kdl", surface("Late orders by week"));
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it("hears of a template that comes while it still asks git about the others", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    const listing = list(tree);
    await new Promise((done) => setImmediate(done));
    put(tree, "refunds.kdl", surface("Refund reasons"));
    expect(files((await listing).worktree ?? { templates: [] })).not.toContain("refunds.kdl");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it("names the branch while a rebase has it off HEAD", async () => {
    const tree = await worktree();
    put(tree, "ships.kdl", surface("How an order ships", "Packed"));
    commit(tree);
    put(shop, "ships.kdl", surface("How an order ships", "Sent"));
    commit(shop);
    expect(() => git(tree, "rebase", "main")).toThrow();
    expect((await its(tree)).branch).toBe("late-orders");
  });

  it("finds the repository's shelf by the path you opened it with, a link too, and lists it once", async () => {
    const link = join(root, "shop-web");
    symlinkSync(shop, link);
    projects = [link];
    trusted = { [link]: trustFingerprint(link) };
    const listed = await list(await worktree());
    expect(listed.projects).toMatchObject([{ folder: link, trusted: true }]);
    expect(listed.worktree).toMatchObject({ trusted: true, repository: link, shared: ["ships.kdl", "slowest.kdl"] });
    // Opened by both, the one you trusted stands for it.
    projects = [shop, link];
    expect((await list(listed.worktree?.folder)).worktree?.repository).toBe(link);
  });

  it("lists the repository's shelf too when no session there made it a project yet", async () => {
    const other = join(root, "code", "shop-api");
    git(root, "clone", "-q", shop, other);
    trusted[other] = trustFingerprint(other);
    shop = other;
    const { projects, worktree: shelf } = await list(await worktree());
    expect(projects.map((p) => p.folder)).toContain(other);
    expect(shelf?.shared).toEqual(["ships.kdl", "slowest.kdl"]);
  });
});

describe("the trust a worktree's shelf goes by", () => {
  const all = ["read", "delete", "tell", "used"];
  /** Nothing of the worktree is listed, and none of its templates can be read or changed. */
  async function expectUnread(tree: string, file: string) {
    const before = readdirSync(kitOf(tree));
    expect(await its(tree)).toMatchObject({ trusted: false, templates: [], shared: [], macros: [], tokens: [] });
    for (const what of all)
      await expect(ask(`templates:${what}`, { shelf: "project", folder: tree, file }, false)).rejects.toThrow(
        "only once you trust its project settings",
      );
    expect(readdirSync(kitOf(tree))).toEqual(before);
  }

  it("reads nothing of a worktree whose repository you never trusted for good", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    trusted = {};
    await expectUnread(tree, "late.kdl");
  });

  it("reads nothing of a worktree whose settings aren't the remembered ones, and still reads the repository", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    expect((await its(tree)).trusted).toBe(true);
    writeFileSync(join(tree, ".mcp.json"), '{"mcpServers":{"db":{"command":"db-mcp"}}}');
    await expectUnread(tree, "late.kdl");
    expect((await list(tree)).projects).toMatchObject([{ folder: shop, trusted: true }]);
  });

  it("reads nothing of the repository once its own settings changed, and tells what both have by name alone", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    put(tree, "slowest.kdl", surface("Slowest pages", "With the code behind them"));
    writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{"db":{"command":"db-mcp"}}}');
    const { projects, worktree: shelf } = await list(tree);
    expect(projects).toMatchObject([{ folder: shop, trusted: false, templates: [] }]);
    expect(shelf?.trusted).toBe(true);
    expect(shelf?.shared).toEqual(["ships.kdl", "slowest.kdl"]);
  });

  it("asks again after the first template of a repository that had none, as decision 2933 has it", async () => {
    git(shop, "rm", "-rq", ".moonvane");
    git(shop, "commit", "-qm", "No templates");
    trusted = { [shop]: trustFingerprint(shop) };
    const tree = await worktree();
    expect(await its(tree)).toMatchObject({ trusted: true, templates: [] });
    const keepTrust = vi.fn(async () => undefined);
    const save = () => saveTemplate(kitOf(tree), surface("Late orders by week"), null);
    const file = await keepingTrust(tree, { trusted: () => trusted, keepTrust }, save);
    expect(keepTrust).not.toHaveBeenCalled();
    await expectUnread(tree, file);
  });
});

describe("a change to a template in a worktree", () => {
  const at = (folder: string, file: string) => ({ shelf: "project", folder, file });

  it("keeps its use and what Claude is told by the repository's path, as a session there is started with", async () => {
    const tree = await worktree();
    await ask("templates:used", at(tree, "ships.kdl"));
    await ask("templates:tell", at(tree, "ships.kdl"), false);
    const key = join(kitOf(shop), "ships.kdl");
    expect(Object.keys(uses.now())).toEqual([key]);
    expect(untold).toEqual([key]);
    const ships = { file: "ships.kdl", told: false, used: expect.any(Number) };
    expect((await its(tree)).templates).toContainEqual(expect.objectContaining(ships));
    expect((await list()).projects[0]?.templates).toContainEqual(expect.objectContaining(ships));
  });

  it("is no rename, move, copy or other use: the Library does those, and lists no worktree", async () => {
    const tree = await worktree();
    writeFileSync(join(root, "library", "questions.kdl"), surface("Open questions"));
    const ships = at(tree, "ships.kdl");
    const calls: [string, unknown, unknown][] = [
      ["rename", ships, "How orders go out"],
      ["describe", ships, "For a question on shipping."],
      ["duplicate", ships, "Another"],
      ["move", ships, { shelf: "own" }],
      ["move", { shelf: "own", file: "questions.kdl" }, { shelf: "project", folder: tree }],
    ];
    for (const [what, ref, to] of calls)
      await expect(ask(`templates:${what}`, ref, to)).rejects.toThrow("once its repository's folder has it");
    expect(readdirSync(kitOf(tree)).sort()).toEqual(["ships.kdl", "slowest.kdl"]);
    expect(readFileSync(join(kitOf(tree), "ships.kdl"), "utf8")).toBe(surface("How an order ships"));
    expect(readdirSync(join(root, "library"))).toEqual(["questions.kdl"]);
  });

  it("is no draft's either: one is neither made from it nor saved over it", async () => {
    const tree = await worktree();
    const refused = "once its repository's folder has it";
    await expect(ask("template-drafts:edit", at(tree, "ships.kdl"))).rejects.toThrow(refused);
    // A draft's file that names it all the same, as one changed by hand can.
    const id = String(await ask("template-drafts:edit", at(shop, "ships.kdl")));
    const file = join(root, "template-drafts", `${id}.json`);
    writeFileSync(file, readFileSync(file, "utf8").replaceAll(kitOf(shop), kitOf(tree)));
    await ask("template-drafts:write", id, surface("How an order ships", "Changed"));
    await expect(ask("template-drafts:save-over", id)).rejects.toThrow(refused);
    expect(readFileSync(join(kitOf(tree), "ships.kdl"), "utf8")).toBe(surface("How an order ships"));
    expect(readdirSync(trash)).toEqual([]);
  });

  it("deletes into the trash, and leaves the repository's file and what is kept of that", async () => {
    const tree = await worktree();
    put(tree, "late.kdl", surface("Late orders by week"));
    for (const file of ["ships.kdl", "late.kdl"]) {
      await ask("templates:tell", at(tree, file), false);
      await ask("templates:delete", at(tree, file));
      expect(existsSync(join(kitOf(tree), file))).toBe(false);
    }
    expect(readdirSync(trash).sort()).toEqual(["late.kdl", "ships.kdl"]);
    expect(readFileSync(join(trash, "late.kdl"), "utf8")).toBe(surface("Late orders by week"));
    expect(existsSync(join(kitOf(shop), "ships.kdl"))).toBe(true);
    // Another worktree can have `late.kdl` too, and it is kept from Claude there by the same path.
    expect(untold).toEqual(["ships.kdl", "late.kdl"].map((file) => join(kitOf(shop), file)));
  });
});

describe("what is kept of a template in a repository opened through a link", () => {
  let link = "";
  let tree = "";
  const real = () => join(kitOf(shop), "ships.kdl");
  const at = (folder: string) => ({ shelf: "project", folder, file: "ships.kdl" });
  /** Whether Claude is told of it, and when it was used, as the repository's shelf and the worktree's have it. */
  const seen = async () => {
    const { projects: listed, worktree: shelf } = await list(tree);
    return [listed[0], shelf].map((one) => {
      const ships = one?.templates.find((t) => t.file === "ships.kdl");
      return [ships?.told, ships?.used];
    });
  };
  /** The flags a session in `cwd` gets of what isn't told and was used. */
  const flags = (cwd: string, of: string | null) => {
    const settings = { untoldTemplates: untold, templatesTold: "chosen", templatesToldMost: 20 } as const;
    return templateArgs(join(root, "library"), { ...settings, offerToSaveTemplate: false }, uses.now(), cwd, of).slice(
      4,
    );
  };
  beforeEach(async () => {
    link = join(root, "shop-web");
    symlinkSync(shop, link);
    projects = [link];
    trusted = { [link]: trustFingerprint(link) };
    tree = await worktree();
  });

  it("is the same for the link and the worktree: turned off in one, used in the other", async () => {
    await ask("templates:tell", at(link), false);
    await ask("templates:used", at(tree));
    const used = uses.now()[real()];
    expect(untold).toEqual([real()]);
    expect(await seen()).toEqual([
      [false, used],
      [false, used],
    ]);
    for (const [cwd, of] of [[link, null] as const, [tree, shop] as const]) {
      const file = join(kitOf(cwd), "ships.kdl");
      expect(flags(cwd, of)).toEqual(["--untold-template", file, "--used-template", file]);
    }
  });

  it("finds what was kept by either path before, and drops both when you turn it on again", async () => {
    const gone = "/gone/shop-api/.moonvane/surfaces/failed.kdl";
    const linked = join(kitOf(link), "ships.kdl");
    untold = [linked, gone];
    const file = join(root, "template-uses.json");
    writeFileSync(file, JSON.stringify({ [linked]: 300, [real()]: 200, [gone]: 100 }));
    uses.load();
    expect(await seen()).toEqual([
      [false, 300],
      [false, 300],
    ]);
    expect(flags(tree, shop)).toContain("--untold-template");
    untold = [linked, real(), gone];
    await ask("templates:tell", at(link), true);
    expect(untold).toEqual([gone]);
    // A use of another one writes the file anew, and keeps what it had.
    await ask("templates:used", { ...at(link), file: "slowest.kdl" });
    const again = new TemplateUses(file);
    again.load();
    expect(again.now()).toMatchObject({ [real()]: 300, [gone]: 100 });
  });

  it("is the same on both of a session's shelves when a project's is a link to your own", async () => {
    const api = join(root, "code", "shop-api");
    mkdirSync(join(api, ".moonvane"), { recursive: true });
    symlinkSync(join(root, "library"), kitOf(api));
    untold = [join(kitOf(api), "questions.kdl")];
    expect(flags(api, null)).toEqual([
      ...["--untold-template", join(root, "library", "questions.kdl")],
      ...["--untold-template", join(kitOf(api), "questions.kdl")],
    ]);
  });

  it("goes along with a rename through the link", async () => {
    untold = [join(kitOf(link), "ships.kdl")];
    await ask("templates:used", at(tree));
    expect(await ask("templates:rename", at(link), "How orders go out")).toBe("how-orders-go-out.kdl");
    const now = join(kitOf(shop), "how-orders-go-out.kdl");
    expect(untold).toEqual([now]);
    expect(Object.keys(uses.now())).toEqual([now]);
  });
});
