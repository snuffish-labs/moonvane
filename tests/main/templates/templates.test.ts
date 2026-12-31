import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trustFingerprint, worktreeFingerprint } from "@moonvane/core/folder-settings";
import { worktreesOf } from "@moonvane/core/protocol";
import { describe, expect, it } from "vitest";
import { remembersTrust, templateArgs } from "../../../src/main/templates/templates.js";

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
});
