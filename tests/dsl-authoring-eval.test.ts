import { describe, expect, it } from "vitest";
import {
  EVAL_TASKS,
  extractDslBlock,
  MALFORMED_CASES,
  runOfflineEval,
  scoreSurfaceCandidate,
} from "../scripts/eval-dsl.js";

describe("DSL authoring eval corpus", () => {
  it("passes 100% of golden v1/v1.1 archetype tasks and malformed diagnostic repair cases", () => {
    const report = runOfflineEval();
    expect(report.taskScores.filter((s) => !s.passed)).toEqual([]);
    expect(report.malformedResults.filter((m) => !m.passed)).toEqual([]);
    expect(report.passedTasks).toBe(EVAL_TASKS.length);
    expect(report.passedMalformed).toBe(MALFORMED_CASES.length);
    expect(report.allPassed).toBe(true);
  });

  it("extracts surface and patch blocks from fenced and raw LLM responses", () => {
    const fenced =
      'Here is the view:\n```kdl\nsurface "a" title="A" { text "hi" }\n```\n```dsl\npatch "a" { data /x = 1 }\n```';
    expect(extractDslBlock(fenced, "surface")).toBe('surface "a" title="A" { text "hi" }');
    expect(extractDslBlock(fenced, "patch")).toBe('patch "a" { data /x = 1 }');
    expect(extractDslBlock('Sure!\nsurface "b" title="B" { text "ok" }', "surface")).toBe(
      'surface "b" title="B" { text "ok" }',
    );
    const corrected =
      '```kdl\nsurface "draft" title="Draft" { bad_node }\n```\nCorrection:\n```kdl\nsurface "fixed" title="Fixed" { text "ok" }\n```';
    expect(extractDslBlock(corrected, "surface")).toBe('surface "fixed" title="Fixed" { text "ok" }');
  });

  it("flags confidence-gating violations and missing required primitives", () => {
    const highTask = EVAL_TASKS.find((t) => t.id === "decision-high-nonblocking");
    expect(highTask).toBeDefined();
    if (!highTask) return;
    // Forces wait=true on a high-confidence task -> waitMatch must fail.
    const score = scoreSurfaceCandidate(
      highTask,
      `
        surface "bad-wait" title="Gzip" slot=stage wait=true {
          recommend "gzip" confidence=high why="Always safe"
          options { option "gzip" title="Yes" { text "ok" } }
        }
      `,
    );
    expect(score.valid).toBe(true);
    expect(score.waitMatch).toBe(false);
    expect(score.passed).toBe(false);
  });
});
