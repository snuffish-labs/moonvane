import { describe, expect, it } from "vitest";
import { type EvalScope, evalBoolExpr, evalExpr, resolveVarPath } from "../src/index.js";

const scope: EvalScope = {
  data: {
    step: 2,
    total: 5,
    status: "Running",
    tags: ["dsl", "ag-ui"],
    meta: { owner: "claude" },
  },
  ui: {
    filter: "waiting",
    open: true,
    emptyList: [],
    note: "",
  },
};

describe("expr evaluator", () => {
  it("evaluates variable paths, comparisons, boolean precedence, and grouping", () => {
    expect(evalBoolExpr("$ui.filter == 'waiting' && $data.step < $data.total", scope)).toEqual({ value: true });
    expect(evalBoolExpr("$ui.open && !($data.step == 5)", scope)).toEqual({ value: true });
    expect(evalBoolExpr("$data.step >= 3 || $data.meta.owner == 'claude'", scope)).toEqual({ value: true });
    expect(evalExpr("$data.tags.1", scope)).toEqual({ value: "ag-ui" });
  });

  it("supports count, empty, contains, and lower built-ins", () => {
    expect(evalExpr("count($data.tags)", scope)).toEqual({ value: 2 });
    expect(evalBoolExpr("empty($ui.emptyList) && empty($ui.note)", scope)).toEqual({ value: true });
    expect(evalBoolExpr("contains($data.tags, 'dsl')", scope)).toEqual({ value: true });
    expect(evalBoolExpr("contains(lower($data.status), 'run')", scope)).toEqual({ value: true });
  });

  it("blocks prototype-chain lookups and unknown identifiers or functions", () => {
    expect(resolveVarPath(scope, "data", ["__proto__"])).toBeUndefined();
    expect(resolveVarPath(scope, "ui", ["constructor"])).toBeUndefined();
    expect(evalExpr("window", scope).error).toBeDefined();
    expect(evalExpr("fetch('https://example.com')", scope).error).toBeDefined();
    expect(evalExpr("$other.x", scope).error).toBeDefined();
  });

  it("resolves $item and $index loop scope variables safely", () => {
    const loopScope = { data: {}, ui: { onlyFailed: true }, item: { name: "auth", status: "fail" }, index: 2 };
    expect(evalExpr("$item.name", loopScope).value).toBe("auth");
    expect(evalExpr("$index", loopScope).value).toBe(2);
    expect(evalBoolExpr("$ui.onlyFailed && $item.status == 'fail'", loopScope).value).toBe(true);
    expect(evalExpr("$item.__proto__", loopScope).value).toBeUndefined();
  });
});

describe("expr edges", () => {
  it.each([
    ["'it\\'s\\n\\t'", "it's\n\t"],
    ["1.5 < 2", true],
    ["-$data.step", -2],
    ["-$data.status", undefined],
    ["2 <= 2", true],
    ["2 >= 2", true],
    ["3 > 2 && 2 >= 3", false],
    ["'a' < 'b'", true],
    ["$data.status > 1", false],
    ["$data.step != 2", false],
    ["false || null", null],
    ["true || $data.step", true],
    ["0 && true", false],
    ["count($data.status)", 7],
    ["count($data.meta)", 1],
    ["count($data.step)", 0],
    ["empty($data.meta)", false],
    ["empty($data.step)", false],
    ["empty($data.nope)", true],
    ["contains($data.step, 2)", false],
    ["contains($data.tags, $data.nope)", false],
    ["lower($data.step)", ""],
    ["$data.tags.x", undefined],
    ["$data.tags.-1", undefined],
    ["$data.meta.nope", undefined],
    ["$data.status.length", undefined],
  ])("evaluates %s to %j", (expr, value) => {
    expect(evalExpr(expr, scope)).toEqual({ value });
  });

  it.each([
    ["'open", "Unterminated string in expression"],
    ["1 # 2", "Unexpected character '#' in expression"],
    ["(1", "Expected ')' in expression"],
    ["count(1", "Expected ')' after count(...)"],
    ["1 2", "Unexpected trailing token '2' in expression"],
    ["1 ==", "Unexpected token 'eof' in expression"],
    [")", "Unexpected token ')' in expression"],
    [`${"(".repeat(20)}1${")".repeat(20)}`, "Expression nesting limit exceeded"],
    [`1${" || 1".repeat(200)}`, "Expression exceeds token limit"],
  ])("fails %s with: %s", (expr, error) => {
    expect(evalExpr(expr, scope)).toEqual({ value: undefined, error });
    expect(evalBoolExpr(expr, scope)).toEqual({ value: false, error });
  });
});
