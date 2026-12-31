import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { templateArgs } from "../../../src/main/templates/templates.js";

describe("templateArgs", () => {
  const library = "/profile/library";
  const untold = [
    "/work/shop/.moonvane/surfaces/late-orders.kdl",
    "/work/blog/.moonvane/surfaces/late-orders.kdl",
    "/profile/library/how-an-order-ships.kdl",
    "/profile/library/deep/not-a-template.kdl",
  ];

  it("names the user's own templates and the ones Claude isn't told of on the session's two shelves", () => {
    expect(templateArgs(library, untold, "/work/shop", null)).toEqual([
      ...["--own-templates", library],
      ...["--untold-template", "/work/shop/.moonvane/surfaces/late-orders.kdl"],
      ...["--untold-template", "/profile/library/how-an-order-ships.kdl"],
    ]);
    expect(templateArgs(library, [], "/work/shop", null)).toEqual(["--own-templates", library]);
  });

  it("keeps a template from a session in a worktree of its repository, as the path that worktree has it at", () => {
    const worktree = "/profile/worktrees/shop-1a2b3c4d/late-fix";
    expect(templateArgs(library, untold, worktree, "/work/shop")).toContain(
      join(worktree, ".moonvane/surfaces/late-orders.kdl"),
    );
    expect(templateArgs(library, untold, worktree, null)).toEqual([
      ...["--own-templates", library],
      ...["--untold-template", "/profile/library/how-an-order-ships.kdl"],
    ]);
  });
});
