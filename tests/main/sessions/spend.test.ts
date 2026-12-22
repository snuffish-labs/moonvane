import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dayOf, spendFile } from "../../../src/main/sessions/spend.js";

const file = () => join(mkdtempSync(join(tmpdir(), "kladler-spend-")), "spend.json");
const NOON = new Date(2026, 11, 16, 12).getTime();
const DAY = 86_400_000;

describe("spendFile", () => {
  it("adds each turn's spend to its local day, and lists the last week newest first", async () => {
    const f = file();
    const spend = spendFile(f);
    await Promise.all([spend.add(0.25, NOON), spend.add(0.5, NOON + 1000), spend.add(2, NOON - DAY)]);
    expect(await spend.days(NOON)).toEqual([
      { day: "2026-12-16", usd: 0.75 },
      { day: "2026-12-15", usd: 2 },
    ]);
    expect(dayOf(NOON)).toBe("2026-12-16");
  });

  it("forgets days older than a week, in the file too", async () => {
    const f = file();
    const spend = spendFile(f);
    await spend.add(1, NOON - 7 * DAY);
    await spend.add(3, NOON - 6 * DAY);
    expect(await spend.days(NOON)).toEqual([{ day: "2026-12-10", usd: 3 }]);
    await spend.add(1, NOON);
    expect(Object.keys(JSON.parse(readFileSync(f, "utf8")))).toEqual(["2026-12-16", "2026-12-10"]);
  });

  it("starts empty without a file, and refuses a file that isn't day totals", async () => {
    const f = file();
    expect(await spendFile(f).days(NOON)).toEqual([]);
    writeFileSync(f, '{"2026-12-16": "a lot"}');
    await expect(spendFile(f).days(NOON)).rejects.toThrow("is not a map of day to dollars");
    await expect(spendFile(f).add(1, NOON)).rejects.toThrow("is not a map of day to dollars");
  });
});
