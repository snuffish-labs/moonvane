import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { serveTemplates } from "../../../src/main/templates/serve-templates.js";
import { TemplateUses } from "../../../src/main/templates/template-uses.js";
import type { Shelves } from "../../../src/shared/templates.js";

// The system's watcher is the one thing faked here: it can't be made to run out of watches for real.
vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  watch: () => {
    throw Object.assign(new Error("ENOSPC: System limit for number of file watchers reached"), { code: "ENOSPC" });
  },
}));

it("lists the shelves all the same when a folder can't be followed, and says why once", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "mv-templates-watch-")));
  const library = join(root, "library");
  mkdirSync(library);
  writeFileSync(join(library, "ships.kdl"), 'surface "ships" title="How an order ships" { text "Packed, then sent" }');
  const known = new KnownFolders(() => []);
  let list: () => unknown = () => undefined;
  const failed = vi.fn();
  const { close } = serveTemplates({
    handle: (channel, answer) => {
      if (channel === "templates:list") list = answer;
    },
    library,
    projects: async () => [],
    worktrees: "/nowhere",
    trusted: () => ({}),
    keepTrust: async () => undefined,
    untold: () => [],
    changeUntold: async () => undefined,
    uses: new TemplateUses(join(root, "template-uses.json")),
    trash: async () => undefined,
    folder: (cwd) => known.check(cwd, root),
    hand: (folders) => known.hand(folders),
    drafts: { dir: join(root, "template-drafts"), changed: () => undefined },
    changed: () => undefined,
    failed,
  });
  try {
    for (const _ of [1, 2]) expect(((await list()) as Shelves).own.map((t) => t.name)).toEqual(["How an order ships"]);
    expect(failed).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ code: "ENOSPC" }));
  } finally {
    close();
    rmSync(root, { recursive: true, force: true });
  }
});
