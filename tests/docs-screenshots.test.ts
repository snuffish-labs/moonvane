import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyShots } from "../scripts/docs-screenshots.ts";

const SHOTS = ["First-mocha.png", "C-queue-mocha.png", "C-new-mocha.png", "V-Review-mocha.png"].flatMap((mocha) => [
  mocha,
  mocha.replace("mocha", "latte"),
]);

function shots(names: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  for (const name of names) writeFileSync(join(dir, name), name);
  return dir;
}

describe("copyShots", () => {
  it("copies each board's build shot to the guide's picture name", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(copyShots(shots(SHOTS), to)).toEqual(
      ["home", "needs-you", "new-session", "review"].flatMap((name) => [`${name}.png`, `${name}-latte.png`]),
    );
    expect(readFileSync(join(to, "review.png"), "utf8")).toBe("V-Review-mocha.png");
    expect(readFileSync(join(to, "review-latte.png"), "utf8")).toBe("V-Review-latte.png");
  });

  it("fails and writes nothing when compare took a shot short", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(() => copyShots(shots(SHOTS.slice(1)), to)).toThrow("took no First-mocha.png");
    expect(existsSync(to)).toBe(false);
  });
});
