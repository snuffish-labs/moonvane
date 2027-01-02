import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { antigravityTrustFingerprint } from "@moonvane/core/antigravity-folder-settings";
import { trustedAlready, trustFingerprint, worktreeFingerprint } from "@moonvane/core/folder-settings";
import { worktreesOf } from "@moonvane/core/protocol";
import { saveTemplate } from "@moonvane/core/surface-kit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepingTrust, kitOf, remembersTrust, templateArgs } from "../../../src/main/templates/templates.js";

describe("templateArgs", () => {
  const library = "/profile/library";
  const untoldTemplates = [
    "/work/shop/.moonvane/surfaces/late-orders.kdl",
    "/work/blog/.moonvane/surfaces/late-orders.kdl",
    "/profile/library/how-an-order-ships.kdl",
    "/profile/library/deep/not-a-template.kdl",
  ];
  const chosen = {
    untoldTemplates,
    templatesTold: "chosen",
    templatesToldMost: 20,
    offerToSaveTemplate: false,
  } as const;
  const START = ["--own-templates", library, "--templates-most", "20"];

  it("names the user's own templates and the ones Claude isn't told of on the session's two shelves", () => {
    expect(templateArgs(library, chosen, {}, "/work/shop", null)).toEqual([
      ...START,
      ...["--untold-template", "/work/shop/.moonvane/surfaces/late-orders.kdl"],
      ...["--untold-template", "/profile/library/how-an-order-ships.kdl"],
    ]);
    expect(templateArgs(library, { ...chosen, untoldTemplates: [] }, {}, "/work/shop", null)).toEqual(START);
  });

  it("keeps a template from a session in a worktree of its repository, as the path that worktree has it at", () => {
    const worktree = "/profile/worktrees/shop-1a2b3c4d/late-fix";
    expect(templateArgs(library, chosen, {}, worktree, "/work/shop")).toContain(
      join(worktree, ".moonvane/surfaces/late-orders.kdl"),
    );
    expect(templateArgs(library, chosen, {}, worktree, null)).toEqual([
      ...START,
      ...["--untold-template", "/profile/library/how-an-order-ships.kdl"],
    ]);
  });

  it("tells of all, of none, of more or fewer, and of the offer to save one, as Settings has it", () => {
    expect(templateArgs(library, { ...chosen, templatesTold: "all" }, {}, "/work/shop", null)).toEqual(START);
    expect(
      templateArgs(library, { ...chosen, templatesTold: "none", templatesToldMost: 40 }, {}, "/work/shop", null),
    ).toEqual(["--own-templates", library, "--templates-most", "0"]);
    expect(
      templateArgs(
        library,
        { ...chosen, untoldTemplates: [], templatesToldMost: 10, offerToSaveTemplate: true },
        {},
        "/work/shop",
        null,
      ),
    ).toEqual(["--own-templates", library, "--templates-most", "10", "--offer-save-template"]);
  });

  it("names the templates of the session's two shelves you used, the last used first", () => {
    const worktree = "/profile/worktrees/shop-1a2b3c4d/late-fix";
    const uses = {
      "/work/shop/.moonvane/surfaces/late-orders.kdl": 100,
      "/profile/library/how-an-order-ships.kdl": 300,
      "/work/blog/.moonvane/surfaces/posts.kdl": 200,
    };
    expect(templateArgs(library, { ...chosen, untoldTemplates: [] }, uses, worktree, "/work/shop")).toEqual([
      ...START,
      ...["--used-template", "/profile/library/how-an-order-ships.kdl"],
      ...["--used-template", join(worktree, ".moonvane/surfaces/late-orders.kdl")],
    ]);
  });
});

describe("remembersTrust", () => {
  it("holds while the folder's settings are the ones remembered, for it or for it and its worktrees", () => {
    const shop = realpathSync(mkdtempSync(join(tmpdir(), "mv-trust-")));
    try {
      mkdirSync(join(shop, ".moonvane/surfaces"), { recursive: true });
      writeFileSync(join(shop, ".moonvane/surfaces/late-orders.kdl"), 'surface "late" { text "Hi" }');
      const forGood = { [shop]: trustFingerprint(shop) };
      const withWorktrees = { [worktreesOf(shop)]: worktreeFingerprint(shop, shop) };
      expect(remembersTrust({}, shop)).toBe(false);
      expect(remembersTrust(forGood, shop)).toBe(true);
      expect(remembersTrust(withWorktrees, shop)).toBe(true);
      // What was trusted is another set of settings now.
      writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{}}');
      expect(remembersTrust(forGood, shop)).toBe(false);
      expect(remembersTrust(withWorktrees, shop)).toBe(false);
    } finally {
      rmSync(shop, { recursive: true, force: true });
    }
  });

  it("recognizes folders trusted via Antigravity until Antigravity project files change", () => {
    const shop = realpathSync(mkdtempSync(join(tmpdir(), "mv-agy-trust-")));
    try {
      mkdirSync(join(shop, ".moonvane/surfaces"), { recursive: true });
      writeFileSync(join(shop, ".moonvane/surfaces/late-orders.kdl"), 'surface "late" { text "Hi" }');
      const agyTrusted = { [shop]: antigravityTrustFingerprint(shop) };
      expect(remembersTrust(agyTrusted, shop)).toBe(true);
      // Editing or adding templates stays trusted; adding a new Antigravity MCP config invalidates it.
      writeFileSync(join(shop, ".moonvane/surfaces/second.kdl"), 'surface "two" { text "Hi" }');
      expect(remembersTrust(agyTrusted, shop)).toBe(true);
      mkdirSync(join(shop, ".gemini"), { recursive: true });
      writeFileSync(join(shop, ".gemini/mcp.json"), '{"mcpServers":{"x":{"command":"x"}}}');
      expect(remembersTrust(agyTrusted, shop)).toBe(false);
    } finally {
      rmSync(shop, { recursive: true, force: true });
    }
  });
});

describe("keepingTrust", () => {
  const LATE = 'surface "late" title="Late orders" { text "Hi" }';
  let root = "";
  let shop = "";
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "mv-keep-trust-")));
    shop = join(root, "shop");
    mkdirSync(shop);
    writeFileSync(join(shop, "CLAUDE.md"), "Small commits.");
    writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{}}');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const save = () => saveTemplate(kitOf(shop), LATE, null);
  /** Saves as `write` does where `trusted` is remembered, and gives what is remembered since. */
  async function kept(trusted: Record<string, string>, write = save): Promise<Record<string, string>> {
    const now = { ...trusted };
    const keepTrust = async (held: { key: string; now: string }[]) => {
      for (const { key, now: fingerprints } of held) now[key] = fingerprints;
    };
    expect(await keepingTrust(shop, { trusted: () => trusted, keepTrust }, write)).toBe("late-orders.kdl");
    return now;
  }
  const remembered = (as: string): Record<string, string> =>
    as === "the folder" ? { [shop]: trustFingerprint(shop) } : { [worktreesOf(shop)]: worktreeFingerprint(shop, shop) };

  it.each(["the folder", "the folder and its worktrees"])(
    "holds on for %s over the template that makes the kit, until something else changes",
    async (as) => {
      // A rule in the folder above loads after the folder's own files, and the kit between the two.
      writeFileSync(join(root, "CLAUDE.md"), "Be brief.");
      const trusted = await kept(remembered(as));
      expect(remembersTrust(trusted, shop)).toBe(true);
      const whose = { worktreeOf: null, trustFor: null, trustedBefore: null };
      const asks = () =>
        trustedAlready(shop, whose, new Map(Object.entries(trusted)), new Map(), trustFingerprint(shop));
      expect(asks()).toContain("asked to remember");
      writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{"db":{"command":"db-mcp"}}}');
      expect(remembersTrust(trusted, shop)).toBe(false);
      expect(asks()).toBeNull();
    },
  );

  it("asks again when another project file changed while the template was saved", async () => {
    const before = () => {
      writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{"db":{"command":"db-mcp"}}}');
      return save();
    };
    expect(remembersTrust(await kept(remembered("the folder"), before), shop)).toBe(false);
  });

  it("asks again when a new project file came while the template was saved", async () => {
    const after = () => {
      const file = save();
      mkdirSync(join(shop, ".claude"));
      writeFileSync(join(shop, ".claude/settings.json"), '{"hooks":{}}');
      return file;
    };
    expect(remembersTrust(await kept(remembered("the folder"), after), shop)).toBe(false);
  });

  it("asks about a kit that appears any other way, also beside the template or right before it", async () => {
    const trusted = remembered("the folder");
    const theirs = () => {
      mkdirSync(kitOf(shop), { recursive: true });
      writeFileSync(join(kitOf(shop), "theirs.kdl"), LATE);
    };
    const beside = () => {
      theirs();
      return save();
    };
    expect(await kept(trusted, beside)).toEqual(trusted);
    rmSync(join(shop, ".moonvane"), { recursive: true });
    theirs();
    expect(remembersTrust(trusted, shop)).toBe(false);
    expect(await kept(trusted)).toEqual(trusted);
  });

  it("gives no trust to a folder whose settings aren't the remembered ones, or never were", async () => {
    expect(await kept({})).toEqual({});
    rmSync(join(shop, ".moonvane"), { recursive: true });
    const trusted = remembered("the folder");
    writeFileSync(join(shop, ".mcp.json"), '{"mcpServers":{"db":{"command":"db-mcp"}}}');
    expect(await kept(trusted)).toEqual(trusted);
  });

  it("still holds for a worktree of the folder, which has no kit until it is committed", async () => {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: shop });
    git("init", "-q");
    git("add", ".");
    git("commit", "-qm", "Start");
    const trusted = new Map(Object.entries(await kept(remembered("the folder"))));
    const whose = { worktreeOf: shop, trustFor: null, trustedBefore: null };
    const said = (lane: string) => {
      git("worktree", "add", "-q", lane);
      return trustedAlready(lane, whose, trusted, new Map(), trustFingerprint(lane));
    };
    expect(said(join(root, "without"))).toContain("Trusted this worktree's project settings");
    git("add", ".");
    git("commit", "-qm", "Add a template");
    expect(said(join(root, "with"))).toContain("Trusted this worktree's project settings");
  });

  it("preserves remembered Antigravity trust over the template that makes the kit", async () => {
    writeFileSync(join(shop, "GEMINI.md"), "Keep edits small.\n");
    const agyBefore = { [shop]: antigravityTrustFingerprint(shop) };
    const trusted = await kept(agyBefore);
    expect(remembersTrust(trusted, shop)).toBe(true);
    const whose = { worktreeOf: null, trustFor: null, trustedBefore: null };
    expect(
      trustedAlready(shop, whose, new Map(Object.entries(trusted)), new Map(), antigravityTrustFingerprint(shop)),
    ).toContain("asked to remember");
  });
});
