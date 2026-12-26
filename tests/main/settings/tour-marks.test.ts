import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TourMarksFile } from "../../../src/main/settings/tour-marks.js";
import type { TourMarks } from "../../../src/shared/tour-marks.js";

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 26, 9), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

function kept(written?: string) {
  const file = join(mkdtempSync(join(tmpdir(), "tour-")), "tour.json");
  if (written !== undefined) writeFileSync(file, written);
  const now = { on: true };
  const failed = vi.fn();
  const told: (TourMarks | null)[] = [];
  const open = () => new TourMarksFile({ file, on: () => now.on, changed: (marks) => told.push(marks), failed });
  const read = (): unknown => JSON.parse(readFileSync(file, "utf8"));
  return { file, now, told, failed, open, read };
}

describe("the Tour's marks", () => {
  it("keeps the day you first used a feature, once, and goes on with it after a relaunch", () => {
    const { open, read, told } = kept();
    const marks = open();
    marks.load();
    expect(marks.now()).toEqual({ tried: {}, known: null });
    marks.tried("zoom");
    vi.setSystemTime(new Date(2026, 11, 28, 9));
    marks.tried("zoom");
    marks.tried("palette");
    const both = { tried: { zoom: "2026-12-26", palette: "2026-12-28" }, known: null };
    expect(read()).toEqual(both);
    expect(told).toHaveLength(2);
    const again = open();
    again.load();
    expect(again.now()).toEqual(both);
  });

  it("knows the features the list held when the Tour closed", () => {
    const { open, read } = kept();
    const marks = open();
    marks.load();
    marks.closed(["zoom", "palette"]);
    expect(read()).toEqual({ tried: {}, known: ["zoom", "palette"] });
  });

  it("keeps nothing while Settings has the marks off, and turning them off removes the file", () => {
    const { open, now, file, told } = kept();
    const marks = open();
    marks.load();
    marks.tried("zoom");
    now.on = false;
    marks.look();
    expect([existsSync(file), marks.now(), told.at(-1)]).toEqual([false, null, null]);
    marks.tried("palette");
    marks.closed(["zoom"]);
    expect([existsSync(file), marks.now()]).toEqual([false, null]);
    now.on = true;
    marks.look();
    expect(told.at(-1)).toEqual({ tried: {}, known: null });
  });

  it("stops, and says so, when the file can't be removed as the marks turn off", () => {
    const { open, now, file, failed, told } = kept();
    const marks = open();
    marks.load();
    // Not a file, so it can't be removed as one.
    mkdirSync(file);
    now.on = false;
    marks.look();
    expect(failed).toHaveBeenCalledOnce();
    expect([marks.now(), told.at(-1)]).toEqual([null, null]);
  });

  it("forgets all it kept", () => {
    const { open, file, told } = kept();
    const marks = open();
    marks.load();
    marks.tried("zoom");
    marks.closed(["zoom"]);
    marks.forget();
    expect([existsSync(file), marks.now(), told.at(-1)]).toEqual([
      false,
      { tried: {}, known: null },
      { tried: {}, known: null },
    ]);
  });

  it("takes nothing but features' ids, so nothing you wrote can end up in it", () => {
    const { open, file } = kept();
    const marks = open();
    marks.load();
    for (const wrong of ["Fix the login", "~/code/shop", "", 7, null, { id: "zoom" }, "x".repeat(61)]) {
      expect(() => marks.tried(wrong)).toThrow("no feature's id");
      expect(() => marks.closed([wrong])).toThrow("no features' ids");
    }
    expect(existsSync(file)).toBe(false);
  });

  it("says that it couldn't write the file, and goes on", () => {
    const { open, file, failed } = kept();
    const marks = open();
    marks.load();
    // A folder in its way.
    mkdirSync(`${file}.tmp`);
    marks.tried("zoom");
    expect(failed).toHaveBeenCalledOnce();
    expect(marks.now()?.tried).toEqual({ zoom: "2026-12-26" });
  });

  it("says that a file it can't read is broken, and the next feature you use replaces it", () => {
    const broken = ["{", "[]", '{"tried":{"zoom":3},"known":null}', '{"tried":{"A name":"2026-12-26"},"known":null}'];
    for (const written of [...broken, '{"tried":{},"known":"zoom"}', '{"tried":{}}']) {
      const { open, read } = kept(written);
      const marks = open();
      expect(() => marks.load(), written).toThrow();
      marks.tried("zoom");
      expect(read()).toEqual({ tried: { zoom: "2026-12-26" }, known: null });
    }
  });
});
