import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { trendReport } from "../../scripts/perf-trend.ts";

/** Saves a run's perf artifact as CI downloads it: one JSON file per measurement. */
function save(dir: string, files: Record<string, unknown>): string {
  mkdirSync(dir, { recursive: true });
  for (const [file, json] of Object.entries(files)) writeFileSync(join(dir, file), JSON.stringify(json));
  return dir;
}

const root = () => mkdtempSync(join(tmpdir(), "perf-trend-"));
const header = ["| Trend on main | This run | Median of earlier runs | Change |", "| --- | --- | --- | --- |"];

describe("trendReport", () => {
  it("gives each number's median over the earlier runs and this run's change from it", () => {
    const dir = root();
    const current = save(join(dir, "current"), {
      "startup.json": { windowShownMs: 990, sessionsReadyMs: 1100 },
      "memory.json": { mainBytes: 252_000_000, rendererBytes: 190_000_000, perSessionBytes: 196_000_000 },
    });
    const runs: [number, number, number][] = [
      [900, 1000, 240_000_000],
      [800, 1300, 250_000_000],
      [1000, 1200, 260_000_000],
      [700, 1100, 230_000_000],
    ];
    for (const [i, [shown, ready, main]] of runs.entries()) {
      save(join(dir, "history", `run-${i}`), {
        "startup.json": { windowShownMs: shown, sessionsReadyMs: ready },
        "memory.json": { mainBytes: main, rendererBytes: 200_000_000, perSessionBytes: 196_000_000 },
      });
    }
    expect(trendReport(current, join(dir, "history"))).toBe(
      [
        ...header,
        "| memory.mainBytes | 252.0 MB | 245.0 MB (4 runs) | +2.9 % |",
        "| memory.rendererBytes | 190.0 MB | 200.0 MB (4 runs) | -5.0 % |",
        "| memory.perSessionBytes | 196.0 MB | 196.0 MB (4 runs) | 0.0 % |",
        "| startup.windowShownMs | 990 ms | 850 ms (4 runs) | +16.5 % |",
        "| startup.sessionsReadyMs | 1100 ms | 1150 ms (4 runs) | -4.3 % |",
      ].join("\n"),
    );
  });

  it("takes the middle run of an odd count, and counts only the runs that kept a number", () => {
    const dir = root();
    const current = save(join(dir, "current"), {
      "startup.json": { windowShownMs: 1000, sessionsReadyMs: 1200 },
      "memory.json": { mainBytes: 250_000_000, rendererBytes: 190_000_000, perSessionBytes: 196_000_000 },
    });
    save(join(dir, "history", "a"), { "startup.json": { windowShownMs: 600, sessionsReadyMs: 900 } });
    save(join(dir, "history", "b"), { "startup.json": { windowShownMs: 2000, sessionsReadyMs: 1000 } });
    save(join(dir, "history", "c"), {
      "startup.json": { windowShownMs: 800, sessionsReadyMs: 1500 },
      "memory.json": { mainBytes: 200_000_000, rendererBytes: 200_000_000, perSessionBytes: 200_000_000 },
    });
    expect(trendReport(current, join(dir, "history")).split("\n")).toEqual(
      expect.arrayContaining([
        "| startup.windowShownMs | 1000 ms | 800 ms (3 runs) | +25.0 % |",
        "| startup.sessionsReadyMs | 1200 ms | 1000 ms (3 runs) | +20.0 % |",
        "| memory.mainBytes | 250.0 MB | 200.0 MB (1 run) | +25.0 % |",
      ]),
    );
  });

  it("shows this run's numbers alone when no earlier run kept any", () => {
    const dir = root();
    const current = save(join(dir, "current"), { "startup.json": { windowShownMs: 829, sessionsReadyMs: 1056 } });
    expect(trendReport(current, join(dir, "nothing downloaded"))).toBe(
      [
        ...header,
        "| startup.windowShownMs | 829 ms | none yet | |",
        "| startup.sessionsReadyMs | 1056 ms | none yet | |",
      ].join("\n"),
    );
  });

  it("handles new metrics that earlier runs did not record yet", () => {
    const dir = root();
    const current = save(join(dir, "current"), {
      "startup.json": { windowShownMs: 900, sessionsReadyMs: 1100, warmSessionMs: 45 },
      "memory.json": {
        mainBytes: 200_000_000,
        rendererBytes: 160_000_000,
        perSessionBytes: 170_000_000,
        multiSessionBytes: 210_000_000,
      },
    });
    save(join(dir, "history", "old-run"), {
      "startup.json": { windowShownMs: 800, sessionsReadyMs: 1000 },
      "memory.json": { mainBytes: 200_000_000, rendererBytes: 160_000_000, perSessionBytes: 170_000_000 },
    });
    expect(trendReport(current, join(dir, "history")).split("\n")).toEqual(
      expect.arrayContaining([
        "| startup.warmSessionMs | 45 ms | none yet | |",
        "| memory.multiSessionBytes | 210.0 MB | none yet | |",
      ]),
    );
  });

  it("fails loudly on a saved file that is not a JSON object", () => {
    const dir = root();
    const current = save(join(dir, "current"), { "startup.json": { windowShownMs: 829 } });
    save(join(dir, "history", "a"), { "startup.json": 829 });
    expect(() => trendReport(current, join(dir, "history"))).toThrow("startup.json is not a JSON object");
  });
});
