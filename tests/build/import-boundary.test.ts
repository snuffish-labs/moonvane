import { globSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(import.meta.dirname, "..", "..", "src");

// `import type` and `export type` are gone from the build. `import { type A }` isn't: verbatimModuleSyntax keeps it.
const RUNTIME_IMPORT =
  /^(?:import|export)\s+(?!type\b)[^;"'()=]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"|(?<!typeof )\bimport\(\s*"([^"]+)"|\bnew URL\(\s*"([^"]+)",\s*import\.meta\.url/gm;

/** What a file loads at run time that a page can't have: Node, Electron, or a file outside the page's folders. */
function outside(file: string, code: string): string[] {
  return [...code.matchAll(RUNTIME_IMPORT)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? "")
    .filter((to) => {
      if (!to.startsWith(".")) return to === "electron" || isBuiltin(to);
      return !/^(renderer|ui|shared)\//.test(relative(src, resolve(src, file, "..", to)).replaceAll("\\", "/"));
    });
}

describe("what the page imports", () => {
  it("is only renderer/, ui/, shared/ and packages at run time", () => {
    const files = globSync("{renderer,ui,shared}/**/*.{ts,tsx}", { cwd: src });
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap((f) => outside(f, readFileSync(join(src, f), "utf8")).map((to) => `${f}: ${to}`));
    expect(found).toEqual([]);
  });

  it("catches every way to load a file, and lets types through", () => {
    const at = "renderer/chat/a.ts";
    expect(outside(at, 'import {\n  MAX,\n  type Mark,\n} from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'import { type Mark } from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'export { MAX } from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'import "../../main/main.js";')).toHaveLength(1);
    expect(outside(at, 'const m = await import("../../main/main.js");')).toHaveLength(1);
    expect(outside(at, 'import { readFile } from "node:fs/promises";\nimport { app } from "electron";')).toHaveLength(
      2,
    );
    expect(outside(at, 'import type { Mark } from "../../main/feedback/feedback.js";')).toEqual([]);
    expect(outside(at, 'import { a } from "../bridge.js";\nimport { useState } from "react";')).toEqual([]);
  });
});
