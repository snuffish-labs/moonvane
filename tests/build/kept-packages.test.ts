import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

const workflows = resolve(import.meta.dirname, "..", "..", ".github", "workflows");
const read = (name: string) => readFileSync(join(workflows, name), "utf8");

/** What a workflow asks actions/cache for: the folders and the key. A difference in either finds nothing. */
const asked = (workflow: string) => /actions\/cache\/restore@.*\n {8}with:\n((?: {10}.*\n)+)/.exec(workflow)?.[1] ?? "";

it("takes the packages in CI by the folders and the key main keeps them by", () => {
  const kept = asked(read("packages.yml"));
  expect(kept).toContain("hashFiles('.nvmrc', 'package-lock.json')");
  expect(kept).toBe(`${asked(read("ci.yml"))}          lookup-only: true\n`);
});

it("installs the packages in CI's docs job, so a lockfile that doesn't fit fails", () => {
  const docs = /\n {2}docs:\n([\s\S]*?)\n {2}\w+:\n/.exec(read("ci.yml"))?.[1];
  expect(docs).toContain('"npm ci"');
  expect(docs).not.toContain("actions/cache");
});
