import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";

// The page is where people look up a key; its keys and defaults must be the code's.
it("lists every setting with its default, as DEFAULT_SETTINGS has them", () => {
  const page = readFileSync(resolve(import.meta.dirname, "..", "..", "docs", "reference", "settings.md"), "utf8");
  const rows = [...page.matchAll(/^\| `(\w+)` \| .+? \| `(.+?)` \| .+ \|$/gm)].map(([, key, value]) => [
    key,
    JSON.parse(value ?? ""),
  ]);
  expect(Object.fromEntries(rows)).toEqual(DEFAULT_SETTINGS);
  expect(rows).toHaveLength(Object.keys(DEFAULT_SETTINGS).length);
});
