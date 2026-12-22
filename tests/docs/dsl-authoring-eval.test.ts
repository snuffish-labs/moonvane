import { describe, expect, it } from "vitest";
import {
  ANSWER_TASKS,
  EVAL_TASKS,
  extractDslBlock,
  formatModelTable,
  LIVE_ACTION_TASKS,
  liveActionEvent,
  MALFORMED_CASES,
  parseCliArgs,
  runOfflineEval,
  scoreAnswerCandidate,
  scoreLiveActionCandidate,
  scoreSurfaceCandidate,
} from "../../scripts/eval-dsl.js";

function taskById<T extends { id: string }>(tasks: readonly T[], id: string): T {
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`No eval task "${id}"`);
  return task;
}

describe("DSL authoring eval corpus", () => {
  it("passes 100% of golden archetype tasks, live actions and malformed diagnostic repair cases", () => {
    const report = runOfflineEval();
    expect(report.taskScores.filter((s) => !s.passed)).toEqual([]);
    expect(report.malformedResults.filter((m) => !m.passed)).toEqual([]);
    expect(report.actionScores.filter((s) => !s.passed)).toEqual([]);
    expect(report.answerScores.filter((s) => !s.passed)).toEqual([]);
    expect(report.passedAnswers).toBe(ANSWER_TASKS.length);
    expect(report.passedTasks).toBe(EVAL_TASKS.length);
    expect(report.passedActions).toBe(LIVE_ACTION_TASKS.length);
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
    expect(extractDslBlock('```json\n{ "x": 1 }\n```\n```kdl\nsurface "c" { text "ok" }\n```', "surface")).toBe(
      'surface "c" { text "ok" }',
    );
    const corrected =
      '```kdl\nsurface "draft" title="Draft" { bad_node }\n```\nCorrection:\n```kdl\nsurface "fixed" title="Fixed" { text "ok" }\n```';
    expect(extractDslBlock(corrected, "surface")).toBe('surface "fixed" title="Fixed" { text "ok" }');
  });

  it("fails an answer that should be shown when it is a Markdown table, waits, or is said again in the chat", () => {
    const task = taskById(ANSWER_TASKS, "answer-pull-request-list");
    const table = "| PR | Title |\n| --- | --- |\n| !412 | Add CSV export |";
    expect(scoreAnswerCandidate(task, `You have 4.\n\n${table}`).reasons).toEqual([
      "wrote a Markdown table in the chat",
      "answered without a surface",
    ]);
    expect(scoreAnswerCandidate(task, `${table}\n${task.goldenAnswer}`).reasons).toEqual([
      "wrote a Markdown table in the chat",
    ]);
    expect(scoreAnswerCandidate(task, task.goldenAnswer.replace("wait=false", "wait=true")).passed).toBe(false);
    expect(scoreAnswerCandidate(task, `${"Again. ".repeat(80)}\n${task.goldenAnswer}`).passed).toBe(false);
    expect(scoreAnswerCandidate(task, task.goldenAnswer.replace(/table .*/, 'text "4 PRs"')).passed).toBe(false);
  });

  it("fails a surface opened for an answer that is one fact", () => {
    const task = taskById(ANSWER_TASKS, "answer-one-fact");
    const shown = '```kdl\nsurface "port" title="Port" wait=false { text "5173" }\n```';
    expect(scoreAnswerCandidate(task, shown).passed).toBe(false);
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

  it("fails a follow-up patch that would leave an invalid surface", () => {
    const task = taskById(EVAL_TASKS, "decision-high-nonblocking");
    const score = scoreSurfaceCandidate(task, task.goldenDsl, 'patch "asset-gzip" { set @asset-gzip.color "red" }');
    expect(score.patchPassed).toBe(false);
    expect(score.reasons).toEqual([expect.stringMatching(/^patched surface invalid: .*color/)]);
  });

  it("accepts any sound slot for a task and rejects the others", () => {
    const highTask = taskById(EVAL_TASKS, "decision-high-nonblocking");
    const withSlot = (slot: string): string => `
      surface "asset-gzip" title="Gzip" slot=${slot} wait=false {
        recommend "gzip" confidence=high why="Always safe"
        options { option "gzip" title="Yes" { text "ok" } }
      }
    `;
    expect(scoreSurfaceCandidate(highTask, withSlot("stage")).passed).toBe(true);
    expect(scoreSurfaceCandidate(highTask, withSlot("inline")).passed).toBe(true);
    const pane = scoreSurfaceCandidate(highTask, withSlot("pane"));
    expect(pane.slotMatch).toBe(false);
    expect(pane.reasons).toContain("expected slot=stage|inline, got pane");
  });
});

describe("surface-event live action eval", () => {
  const task = taskById(LIVE_ACTION_TASKS, "surface-event-rerun");

  it("shows Claude the click in the format the surface broker sends", () => {
    expect(liveActionEvent(task)).toBe(
      'surface-event "ci-run" { action "rerun-failed" payload=2 ui={"tab":"failed"} }',
    );
  });

  const patchWith = (id: string, ops: string): string => `patch "${id}" {\n${ops}\n}`;
  const allEffects = 'data /failedCount = 0\nset @run-progress.label "Re-running"\nremove @rerun';

  it("passes a patch with every effect the task asks for, in its own words", () => {
    const viaReplace =
      'data /failedCount = 0\nreplace @run-progress { progress value=$data.done max=$data.total label="2 re-running" }\nremove @rerun';
    expect(scoreLiveActionCandidate(task, patchWith("ci-run", allEffects))).toEqual({
      id: task.id,
      passed: true,
      reasons: [],
    });
    expect(scoreLiveActionCandidate(task, patchWith("ci-run", viaReplace)).passed).toBe(true);
  });

  it("names each effect of the golden patch that the answer leaves out", () => {
    expect(scoreLiveActionCandidate(task, patchWith("ci-run", 'set @run-progress.label "Re-running"')).reasons).toEqual(
      ["expected $data.failedCount = 0", "expected @rerun removed"],
    );
    expect(scoreLiveActionCandidate(task, patchWith("ci-run", "data /done = 14")).reasons).toEqual([
      "expected $data.failedCount = 0",
      "expected @run-progress.label changed",
      "expected @rerun removed",
    ]);
  });

  it("fails a patch for another surface or a node that does not exist", () => {
    expect(scoreLiveActionCandidate(task, patchWith("ci-status", allEffects)).reasons).toEqual([
      'patch targets "ci-status", expected "ci-run"',
    ]);
    expect(scoreLiveActionCandidate(task, patchWith("ci-run", `${allEffects}\nremove @retry`)).reasons).toEqual([
      "patch missing targets: retry",
    ]);
  });

  it("fails a patch that does not parse or leaves an invalid surface", () => {
    const reopened = scoreLiveActionCandidate(task, 'surface "ci-run" title="Again" { text "Hi" }');
    expect(reopened.passed).toBe(false);
    expect(reopened.reasons[0]).toMatch(/^patch parse failed: .*patch/);
    const badProp = scoreLiveActionCandidate(task, patchWith("ci-run", `${allEffects}\nset @run-progress.color "red"`));
    expect(badProp.reasons).toHaveLength(1);
    expect(badProp.reasons[0]).toMatch(/^patched surface invalid: .*color/);
  });
});

describe("eval:dsl flags and model comparison", () => {
  it("runs the live eval once per model named in --models", () => {
    const opts = parseCliArgs(["--sdk", "--models", "sonnet, opus,haiku"]);
    expect(opts.models).toEqual(["sonnet", "opus", "haiku"]);
    expect(opts.live).toBe(true);
    expect(opts.provider).toBe("sdk");
    expect(parseCliArgs(["--models", "opus"]).live).toBe(true);
  });

  it("keeps the offline eval the default and --model a single model", () => {
    expect(parseCliArgs([])).toMatchObject({ live: false, models: [] });
    expect(parseCliArgs(["--live", "--model", "opus"])).toMatchObject({ live: true, models: ["opus"] });
  });

  it("refuses --model with --models and an empty --models", () => {
    expect(() => parseCliArgs(["--model", "opus", "--models", "sonnet,haiku"])).toThrow(/not both/);
    expect(() => parseCliArgs(["--models", ","])).toThrow(/at least one model/);
  });

  it("prints one table with a column per model and a pass rate per model", () => {
    const table = formatModelTable([
      {
        model: "sonnet",
        scores: [
          { id: "inline-approval", passed: true, reasons: [] },
          { id: "surface-event-rerun", passed: true, reasons: [] },
        ],
      },
      {
        model: "haiku",
        scores: [
          { id: "inline-approval", passed: false, reasons: ["missing primitives: code"] },
          { id: "surface-event-rerun", passed: true, reasons: [] },
        ],
      },
    ]);
    expect(table).toBe(
      [
        "| Case | sonnet | haiku |",
        "| --- | --- | --- |",
        "| inline-approval | PASS | FAIL |",
        "| surface-event-rerun | PASS | PASS |",
        "| Passed | 2/2 (100%) | 1/2 (50%) |",
        "",
      ].join("\n"),
    );
  });
});
