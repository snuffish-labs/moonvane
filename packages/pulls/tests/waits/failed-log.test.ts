import { describe, expect, it } from "vitest";
import { aroundFailure } from "../../src/waits/failed-log.js";

describe("a build's log", () => {
  const lines = (n: number, what: string) => Array.from({ length: n }, (_, i) => `${what} ${i}`);

  it("is cut around its errors, and says so", () => {
    const { log, cut } = aroundFailure([...lines(500, "before"), "##[error]No", ...lines(500, "after")].join("\n"));
    expect(cut).toBe(true);
    expect(log.split("\n")).toEqual([...lines(500, "before").slice(-40), "##[error]No", ...lines(5, "after")]);
  });

  it("is its end when no line is marked as an error", () => {
    const { log, cut } = aroundFailure(lines(100, "line").join("\n"));
    expect(log.split("\n")).toEqual(lines(100, "line").slice(-40));
    expect(cut).toBe(true);
    expect(aroundFailure("\u001b[31mshort\u001b[0m")).toEqual({ log: "short", cut: false });
  });

  it("is at most 200 lines and 20 000 characters, and never without the first error", () => {
    const many = aroundFailure(lines(500, "##[error]x").join("\n"));
    expect(many.log.split("\n").length).toBeLessThanOrEqual(200);
    expect(many.cut).toBe(true);
    const long = aroundFailure([...lines(40, "x".repeat(2000)), "##[error]No", "y".repeat(50_000)].join("\n"));
    expect(long.log).toContain("##[error]No");
    expect(long.log.length).toBeLessThanOrEqual(20_001);
    const unmarked = aroundFailure([...lines(40, "x".repeat(2000)), "the end"].join("\n"));
    expect(unmarked.log.endsWith("the end")).toBe(true);
  });
});
