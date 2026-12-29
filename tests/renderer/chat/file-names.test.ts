import { expect, it } from "vitest";
import { matchFiles, mentionOf, namedFiles } from "../../../src/renderer/chat/file-names.js";
import { changedPaths } from "../../../src/renderer/chat/turn-steps.js";

const SHOP = {
  folder: "/work/shop",
  paths: [
    "README.md",
    "src/cart/total.ts",
    "tests/cart/total.test.ts",
    "src/refund/RefundTotals.tsx",
    "src/totals/a.ts",
  ],
};
const names = (query: string, changed: string[] = []) =>
  matchFiles(namedFiles([SHOP], new Set(changed), SHOP.folder), query).map((f) => f.path);

it("finds a file by its name before one whose folders match, and a folder too", () => {
  expect(names("total")).toEqual([
    "src/cart/total.ts",
    "tests/cart/total.test.ts",
    "src/totals/",
    "src/refund/RefundTotals.tsx",
    "src/totals/a.ts",
  ]);
  expect(names("cart/to")).toEqual(["src/cart/total.ts", "tests/cart/total.test.ts"]);
  expect(names("nothing")).toEqual([]);
});

it("puts the files Claude changed first, and lists the nearest when nothing is typed after the @", () => {
  expect(names("total", ["/work/shop/tests/cart/total.test.ts"])[0]).toBe("tests/cart/total.test.ts");
  expect(names("").slice(0, 3)).toEqual(["README.md", "src/", "tests/"]);
  expect(names("", ["/work/shop/src/totals/a.ts"])[0]).toBe("src/totals/a.ts");
});

it("puts the one you typed in full before those Claude changed", () => {
  const near = { folder: "/w", paths: ["src/total.ts", "src/total.test.ts"] };
  const files = namedFiles([near], new Set(["/w/src/total.test.ts"]), "/w");
  for (const typed of ["src/total.ts", "total.ts"]) expect(matchFiles(files, typed)[0]?.path).toBe("src/total.ts");
});

it("tells a file by its name and folder, and names one outside the session's folder by its whole path", () => {
  const api = { folder: "/work/checkout-api", paths: ["src/send.ts", "go.mod"] };
  const found = matchFiles(namedFiles([SHOP, api], new Set(), SHOP.folder), "send");
  expect(found).toEqual([
    {
      path: "/work/checkout-api/src/send.ts",
      name: "send.ts",
      at: "checkout-api/src",
      changed: false,
      isFolder: false,
    },
  ]);
  expect(matchFiles(namedFiles([SHOP, api], new Set(), SHOP.folder), "go.mod")[0]?.at).toBe("checkout-api");
  // What goes to a coordinator, which may run elsewhere.
  expect(namedFiles([api], new Set(), null).map((f) => f.path)).toContain("/work/checkout-api/go.mod");
});

it("quotes a path Claude Code would otherwise cut short", () => {
  expect(mentionOf("src/cart/total.ts")).toBe("@src/cart/total.ts");
  expect(mentionOf("app/[id]/page.tsx")).toBe("@app/[id]/page.tsx");
  expect(mentionOf("docs/")).toBe("@docs/");
  expect(mentionOf("docs/my notes.md")).toBe('@"docs/my notes.md"');
  expect(mentionOf("app/(shop)/")).toBe('@"app/(shop)/"');
  expect(mentionOf("copy (1)")).toBe('@"copy (1)"');
});

it("counts a file as changed once an edit of it went through, not one Claude only read or failed to edit", () => {
  const call = (id: string, name: string, path: string, state: "complete" | "error") => [
    ...[
      {
        type: "tool-call" as const,
        id,
        name,
        arguments: "",
        input: { file_path: path },
        state: "input-complete" as const,
      },
    ],
    ...[{ type: "tool-result" as const, toolCallId: id, content: "", state }],
  ];
  const parts = [
    ...call("1", "Edit", "/work/shop/a.ts", "complete"),
    ...call("2", "Read", "/work/shop/b.ts", "complete"),
    ...call("3", "Write", "/work/shop/c.ts", "error"),
  ];
  expect([...changedPaths([{ id: "m", role: "assistant", parts }])]).toEqual(["/work/shop/a.ts"]);
});
