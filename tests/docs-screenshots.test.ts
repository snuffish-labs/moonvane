import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyShots } from "../scripts/docs-screenshots.ts";

/** Each guide picture and the board whose build shot it is. */
const PICTURES = [
  ["home", "First"],
  ["needs-you", "C-queue"],
  ["new-session", "C-new"],
  ["review", "V-Review"],
  ["pr-inbox", "V-PRs"],
  ["pr-review", "V-PR"],
  ["pr-chapters", "PRV-Chapters"],
  ["pr-threads", "PRD-Threads"],
  ["pr-iterations", "PRD-Iterations"],
  ["your-pr", "F-Author"],
  ["phase-done", "I-Phase"],
  ["handoff", "I-Handoff"],
  ["next-phase", "I-Next"],
  ["history", "V-History"],
  ["history-plans", "I-History"],
  ["leader", "K-leader"],
  ["hints", "K-hints"],
  ["command-line", "K-command"],
  ["shortcuts", "V-Keys"],
  ["workspace", "Workspace"],
  ["pane-keys", "Workspace-keys"],
] as const;

const SHOTS = PICTURES.flatMap(([, board]) => [`${board}-mocha.png`, `${board}-latte.png`]);

function shots(names: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  for (const name of names) writeFileSync(join(dir, name), name);
  return dir;
}

describe("copyShots", () => {
  it("copies each board's build shot to the guide's picture name", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(copyShots(shots(SHOTS), to)).toEqual(PICTURES.flatMap(([name]) => [`${name}.png`, `${name}-latte.png`]));
    for (const [name, board] of PICTURES) {
      expect(readFileSync(join(to, `${name}.png`), "utf8")).toBe(`${board}-mocha.png`);
      expect(readFileSync(join(to, `${name}-latte.png`), "utf8")).toBe(`${board}-latte.png`);
    }
  });

  it("fails and writes nothing when compare took a shot short", () => {
    const to = join(mkdtempSync(join(tmpdir(), "guide-")), "images");
    expect(() => copyShots(shots(SHOTS.slice(1)), to)).toThrow("took no First-mocha.png");
    expect(existsSync(to)).toBe(false);
  });
});
