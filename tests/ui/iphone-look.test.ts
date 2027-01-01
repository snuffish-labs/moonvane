import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LATTE, MOCHA } from "../../apps/iphone/src/look.ts";

it("has MoonVane's own colours, in light and in dark", () => {
  const css = readFileSync(new URL("../../src/ui/tokens.css", import.meta.url), "utf8");
  const pairs = [...css.matchAll(/^ {2}--([\w-]+): light-dark\((#\w+), (#\w+)\)/gm)].map(([, role, latte, mocha]) => [
    role,
    [latte, mocha],
  ]);
  const roles = Object.fromEntries(pairs) as Record<string, string[]>;
  const ours = Object.entries(LATTE).map(([role, latte]) => [role, [latte, MOCHA[role as keyof typeof MOCHA]]]);
  expect(Object.fromEntries(ours)).toEqual(Object.fromEntries(ours.map(([role]) => [role, roles[role as string]])));
});
