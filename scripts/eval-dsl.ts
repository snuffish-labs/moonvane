// Offline DSL authoring regression corpus and opt-in live Claude authoring eval harness (`npm run eval:dsl`).

import { execFileSync } from "node:child_process";
import { formatSurfaceDiagnostics, SURFACE_PROMPT } from "@kladler/core";
import {
  applySurfacePatch,
  type DslNode,
  extractSurfaceSummary,
  type JsonObject,
  parseAndValidateSurface,
  parsePatch,
  parseReply,
  type SurfaceReply,
  serializeReply,
} from "@kladler/dsl";

export type EvalTask = {
  id: string;
  prompt: string;
  requiredPrimitives: readonly string[];
  expectedSlot?: "stage" | "inline" | "pane";
  expectedWait?: boolean;
  expectedConfidence?: "high" | "medium" | "low";
  expectReplaces?: boolean;
  initialData?: JsonObject;
  goldenDsl: string;
  goldenPatch?: string;
  sampleReply?: SurfaceReply;
};

export type MalformedCase = {
  id: string;
  kind: "surface" | "patch";
  dsl: string;
  expectedCode: string;
  expectedHintFragment: string;
};

export type EvalCaseScore = {
  id: string;
  passed: boolean;
  valid: boolean;
  diagnosticCount: number;
  missingPrimitives: string[];
  waitMatch: boolean;
  confidenceMatch: boolean;
  slotMatch: boolean;
  replacesMatch: boolean;
  patchPassed: boolean;
  replyRoundtripPassed: boolean;
  reasons: string[];
};

export type OfflineEvalReport = {
  taskScores: EvalCaseScore[];
  malformedResults: { id: string; passed: boolean; codes: string[]; formatted: string }[];
  passedTasks: number;
  passedMalformed: number;
  allPassed: boolean;
};

export const EVAL_TASKS: readonly EvalTask[] = [
  {
    id: "decision-medium",
    prompt:
      "Ask the user to pick between Token Bucket and Fixed Window rate limiting at medium confidence with pros, cons, and a recommendation.",
    requiredPrimitives: ["surface", "recommend", "options", "option", "text"],
    expectedSlot: "stage",
    expectedWait: true,
    expectedConfidence: "medium",
    goldenDsl: `
      surface "rate-limit" title="Rate limiter strategy" slot=stage {
        recommend "bucket" confidence=medium why="Handles bursts with O(1) memory." cost="One Redis key per user."
        options layout=columns {
          option "bucket" title="Token bucket" recommended=true pros=["Smooths bursts"] cons=["Extra Redis state"] {
            text "Refills tokens steadily up to burst capacity."
          }
          option "window" title="Fixed window" pros=["Simple counter"] cons=["Window-edge spike"] {
            text "Resets a counter every minute."
          }
        }
      }
    `,
    sampleReply: { surfaceId: "rate-limit", pick: ["bucket"], note: "Use 60 rpm default." },
  },
  {
    id: "decision-high-nonblocking",
    prompt:
      "Show a high-confidence recommendation for enabling gzip compression on static assets without blocking the user.",
    requiredPrimitives: ["surface", "recommend", "options", "option"],
    expectedSlot: "stage",
    expectedWait: false,
    expectedConfidence: "high",
    goldenDsl: `
      surface "asset-gzip" title="Static compression" slot=stage {
        recommend "gzip" confidence=high why="Standard practice with negligible CPU overhead."
        options {
          option "gzip" title="Enable gzip" recommended=true {
            text "Compresses JS and CSS responses above 1 kB."
          }
          option "off" title="Leave uncompressed" {
            text "Skip response compression."
          }
        }
      }
    `,
  },
  {
    id: "mixable-editable-mockup",
    prompt:
      "Present two mixable Klådler-kit header mockups with swappable top/meta parts, editable copy, custom tokens, and a scoring matrix.",
    requiredPrimitives: ["surface", "recommend", "tokens", "options", "option", "frame", "part", "bar", "matrix"],
    expectedSlot: "stage",
    expectedWait: true,
    expectedConfidence: "medium",
    goldenDsl: `
      surface "header-mockup" title="Workspace header" slot=stage wait=true {
        recommend "compact" confidence=medium why="Saves vertical space."
        tokens { --density "1" }
        options layout=columns mixable=true {
          option "tall" title="Two-row header" {
            frame kit=kladler width=360 {
              part "top" {
                bar {
                  text id="tall-title" "Workspaces" role=heading editable=true
                  spacer
                  button id="tall-new" label="New" variant=primary editable=true
                }
              }
              part "meta" {
                badge "3 active" tone=accent
              }
            }
          }
          option "compact" title="Single compact bar" recommended=true {
            frame kit=kladler width=360 {
              part "top" {
                bar density=compact {
                  text id="compact-title" "Workspaces" role=heading editable=true
                  spacer
                  button id="compact-new" label="New" variant=primary editable=true
                }
              }
              part "meta" {
                badge "Compact" tone=ok
              }
            }
          }
        }
        matrix criteria=["Clarity", "Density"] scale=5
      }
    `,
    sampleReply: {
      surfaceId: "header-mockup",
      pick: ["compact"],
      mix: { top: "compact", meta: "tall" },
      edits: [{ target: "compact-title", before: "Workspaces", after: "Sessions" }],
      tokens: { "--density": "0.9" },
    },
  },
  {
    id: "live-telemetry-dashboard",
    prompt:
      "Build a non-blocking live CI dashboard using sparklines, a filterable table bound to $ui.q, an each loop over $data.alerts, and a progress bar.",
    requiredPrimitives: ["surface", "state", "sparkline", "input", "table", "each", "row", "progress"],
    expectedSlot: "stage",
    expectedWait: false,
    initialData: {
      done: 3,
      total: 5,
      latencies: [40, 44, 39, 52],
      suites: [{ suite: "dsl", status: "pass", ms: 180 }],
      alerts: [{ title: "Bundle size", detail: "91% of cap", level: "warn" }],
    },
    goldenDsl: `
      surface "ci-dash" title="CI Health" slot=stage wait=false {
        state { q="" }
        vstack gap=sm {
          progress id="ci-prog" value=$data.done max=$data.total label="Suites"
          sparkline values=$data.latencies label="p95 ms" kind=line
          input bind=$ui.q label="Filter suites" placeholder="Filter…"
          table from=$data.suites cols=["suite", "status", "ms"] filter=$ui.q empty="No matches"
          list {
            each in=$data.alerts empty="No alerts" {
              row title=$item.title subtitle=$item.detail badge=$item.level tone=warn
            }
          }
        }
      }
    `,
    goldenPatch: `
      patch "ci-dash" {
        data /done = 5
        set @ci-prog.label "All suites complete"
      }
    `,
  },
  {
    id: "shiki-code-diff-review",
    prompt:
      "Create a blocking code review surface with a disclosure section containing Shiki-highlighted TypeScript code and a unified diff with line numbers enabled.",
    requiredPrimitives: ["surface", "disclosure", "code", "diff"],
    expectedSlot: "stage",
    expectedWait: true,
    goldenDsl: `
      surface "retry-review" title="Retry helper review" slot=stage wait=true {
        disclosure title="Implementation and diff" open=true {
          vstack gap=sm {
            code id="retry-code" lang=ts file="src/retry.ts" lines=true """
export async function retry(fn: () => Promise<void>, tries = 3) {
  for (let i = 0; i < tries; i++) await fn();
}
"""
            diff id="retry-diff" file="src/retry.ts" lines=true """
@@ -1,2 +1,3 @@
-export async function retry(fn: () => Promise<void>, tries = 3) {
+export async function retry(fn: () => Promise<void>, tries = 4) {
   for (let i = 0; i < tries; i++) await fn();
"""
          }
        }
      }
    `,
    sampleReply: {
      surfaceId: "retry-review",
      comments: [{ target: "retry-code:1-2", note: "Add exponential backoff." }],
    },
  },
  {
    id: "revision-diff-mockup",
    prompt:
      "Author revision v2 of a billing card that replaces billing-v1, includes an editable card title, bar sparkline, and editable primary CTA button.",
    requiredPrimitives: ["surface", "frame", "card", "sparkline", "button"],
    expectedSlot: "stage",
    expectedWait: true,
    expectReplaces: true,
    initialData: { usage: [12, 18, 26, 31] },
    goldenDsl: `
      surface "billing-v2" title="Billing card v2" slot=stage wait=true replaces="billing-v1" {
        frame kit=kladler width=360 {
          card id="bill-card" title="Monthly usage" editable=true {
            sparkline values=$data.usage label="Requests" kind=bar
            button id="bill-cta" label="Set spend cap" variant=primary editable=true on-click=emit("set-cap")
          }
        }
      }
    `,
  },
  {
    id: "inline-approval",
    prompt:
      "Create an inline blocking approval surface for running a high-risk Bash command with Allow once and Deny actions.",
    requiredPrimitives: ["surface", "approval", "code", "button"],
    expectedSlot: "inline",
    expectedWait: true,
    goldenDsl: `
      surface "approve-reset" title="Approve Bash" slot=inline wait=true {
        approval tool="Bash" risk=high {
          code lang=sh "git reset --hard HEAD~1"
          hstack gap=sm {
            button label="Allow once" variant=primary kbd="1" on-click=emit("allow")
            button label="Deny" variant=danger kbd="2" on-click=emit("deny")
          }
        }
      }
    `,
    sampleReply: { surfaceId: "approve-reset", action: { name: "allow" } },
  },
  {
    id: "interactive-settings-form",
    prompt:
      "Build a blocking configuration surface with state defaults, toggle, select, slider, and a conditional when block.",
    requiredPrimitives: ["surface", "state", "toggle", "select", "slider", "when"],
    expectedSlot: "stage",
    expectedWait: true,
    goldenDsl: `
      surface "worker-config" title="Worker pool config" slot=stage wait=true {
        state { autoscale=true, region="eu-north", concurrency=4 }
        vstack gap=sm {
          toggle bind=$ui.autoscale label="Enable autoscaling"
          select bind=$ui.region label="Region" options=["eu-north", "us-east", "ap-south"]
          when "$ui.autoscale == true" {
            slider bind=$ui.concurrency label="Max workers" min=1 max=16 step=1
          }
        }
      }
    `,
    sampleReply: {
      surfaceId: "worker-config",
      ui: { autoscale: true, region: "eu-north", concurrency: 8 },
    },
  },
];

export const MALFORMED_CASES: readonly MalformedCase[] = [
  {
    id: "raw-html-div",
    kind: "surface",
    dsl: 'surface "bad-html" title="Bad" { div { text "hello" } }',
    expectedCode: "unknown-primitive",
    expectedHintFragment: "no raw HTML",
  },
  {
    id: "mutate-data-in-action",
    kind: "surface",
    dsl: 'surface "bad-act" title="Bad" { button label="Inc" on-click=set($data.n, 1) }',
    expectedCode: "invalid-action-target",
    expectedHintFragment: "surface_patch",
  },
  {
    id: "missing-surface-root",
    kind: "surface",
    dsl: 'vstack { text "Orphan" }',
    expectedCode: "expected-surface",
    expectedHintFragment: "root `surface",
  },
  {
    id: "unknown-prop",
    kind: "surface",
    dsl: 'surface "bad-prop" title="Bad" { text "Hi" color="red" }',
    expectedCode: "unknown-prop",
    expectedHintFragment: "allowed props",
  },
  {
    id: "invalid-enum-slot",
    kind: "surface",
    dsl: 'surface "bad-slot" title="Bad" slot=modal { text "Hi" }',
    expectedCode: "invalid-enum",
    expectedHintFragment: "enum values",
  },
  {
    id: "leaf-with-children",
    kind: "surface",
    dsl: 'surface "bad-leaf" title="Bad" { badge "ok" { text "nested" } }',
    expectedCode: "unexpected-children",
    expectedHintFragment: "Leaf primitives",
  },
  {
    id: "unterminated-multiline-string",
    kind: "surface",
    dsl: 'surface "bad-str" title="Bad" { code lang=ts """const x = 1',
    expectedCode: "unterminated-string",
    expectedHintFragment: "Close every",
  },
  {
    id: "duplicate-node-id",
    kind: "surface",
    dsl: 'surface "bad-dup" title="Bad" { text id="same" "A"\n text id="same" "B" }',
    expectedCode: "duplicate-id",
    expectedHintFragment: "unique `id=`",
  },
  {
    id: "non-patch-root",
    kind: "patch",
    dsl: 'surface "not-a-patch" title="Oops" { text "Hi" }',
    expectedCode: "expected-patch",
    expectedHintFragment: "patch",
  },
];

function collectKinds(node: DslNode, out: Set<string>): void {
  out.add(node.kind);
  for (const child of node.children) collectKinds(child, out);
}

/** Extracts a `surface` or `patch` DSL block from fenced or raw LLM output. */
export function extractDslBlock(raw: string, rootKind: "surface" | "patch" = "surface"): string {
  const fenceRe = /```(?:kdl|dsl|text)?\s*\n([\s\S]*?)```/gi;
  for (const match of raw.matchAll(fenceRe)) {
    const body = (match[1] ?? "").trim();
    if (body.startsWith(`${rootKind} `) || body.startsWith(`${rootKind}"`)) return body;
  }
  const idx = raw.indexOf(`${rootKind} "`);
  return idx >= 0 ? raw.slice(idx).trim() : raw.trim();
}

function checkPatchStep(
  surface: DslNode,
  initialData: JsonObject | undefined,
  patchDsl: string | undefined,
  reasons: string[],
): boolean {
  if (!patchDsl) return true;
  const parsed = parsePatch(patchDsl);
  if (!parsed.patch || parsed.diagnostics.length > 0) {
    reasons.push(`patch parse failed: ${formatSurfaceDiagnostics(parsed.diagnostics)}`);
    return false;
  }
  const applied = applySurfacePatch(surface, initialData ?? {}, parsed.patch);
  if (applied.missing.length > 0) {
    reasons.push(`patch missing targets: ${applied.missing.join(", ")}`);
    return false;
  }
  return true;
}

function checkReplyRoundtrip(sampleReply: SurfaceReply | undefined, reasons: string[]): boolean {
  if (!sampleReply) return true;
  const dsl = serializeReply(sampleReply);
  const parsed = parseReply(dsl);
  if (!parsed.reply || parsed.diagnostics.length > 0) {
    reasons.push(`reply roundtrip failed: ${formatSurfaceDiagnostics(parsed.diagnostics)}`);
    return false;
  }
  return true;
}

/** Scores a candidate DSL surface (and optional follow-up patch) against an `EvalTask`. */
export function scoreSurfaceCandidate(task: EvalTask, candidateDsl: string, patchDsl?: string): EvalCaseScore {
  const reasons: string[] = [];
  const validated = parseAndValidateSurface(candidateDsl);
  if (!validated.valid || !validated.surface) {
    reasons.push(`validation failed: ${formatSurfaceDiagnostics(validated.diagnostics)}`);
    return {
      id: task.id,
      passed: false,
      valid: false,
      diagnosticCount: validated.diagnostics.length,
      missingPrimitives: [...task.requiredPrimitives],
      waitMatch: false,
      confidenceMatch: false,
      slotMatch: false,
      replacesMatch: false,
      patchPassed: !patchDsl,
      replyRoundtripPassed: true,
      reasons,
    };
  }

  const kinds = new Set<string>();
  collectKinds(validated.surface, kinds);
  const missingPrimitives = task.requiredPrimitives.filter((k) => !kinds.has(k));
  if (missingPrimitives.length > 0) reasons.push(`missing primitives: ${missingPrimitives.join(", ")}`);

  const summary = extractSurfaceSummary(validated.surface);
  const waitMatch = task.expectedWait === undefined || summary.wait === task.expectedWait;
  if (!waitMatch) reasons.push(`expected wait=${task.expectedWait}, got ${summary.wait}`);

  const confidenceMatch = task.expectedConfidence === undefined || summary.confidence === task.expectedConfidence;
  if (!confidenceMatch) reasons.push(`expected confidence=${task.expectedConfidence}, got ${summary.confidence}`);

  const slotMatch = task.expectedSlot === undefined || summary.slot === task.expectedSlot;
  if (!slotMatch) reasons.push(`expected slot=${task.expectedSlot}, got ${summary.slot}`);

  const replacesMatch = !task.expectReplaces || Boolean(summary.replaces);
  if (!replacesMatch) reasons.push("expected replaces=... attribute on surface");

  const patchPassed = checkPatchStep(validated.surface, task.initialData, patchDsl, reasons);
  const replyRoundtripPassed = checkReplyRoundtrip(task.sampleReply, reasons);

  return {
    id: task.id,
    passed: reasons.length === 0,
    valid: true,
    diagnosticCount: validated.diagnostics.length,
    missingPrimitives,
    waitMatch,
    confidenceMatch,
    slotMatch,
    replacesMatch,
    patchPassed,
    replyRoundtripPassed,
    reasons,
  };
}

/** Runs the deterministic offline regression suite over all golden archetypes and malformed edge cases. */
export function runOfflineEval(): OfflineEvalReport {
  const taskScores = EVAL_TASKS.map((t) => scoreSurfaceCandidate(t, t.goldenDsl, t.goldenPatch));
  const malformedResults = MALFORMED_CASES.map((c) => {
    const diagnostics = c.kind === "patch" ? parsePatch(c.dsl).diagnostics : parseAndValidateSurface(c.dsl).diagnostics;
    const codes = diagnostics.map((d) => d.code);
    const formatted = formatSurfaceDiagnostics(diagnostics);
    const passed = codes.includes(c.expectedCode) && formatted.includes(c.expectedHintFragment);
    return { id: c.id, passed, codes, formatted };
  });
  const passedTasks = taskScores.filter((s) => s.passed).length;
  const passedMalformed = malformedResults.filter((m) => m.passed).length;
  return {
    taskScores,
    malformedResults,
    passedTasks,
    passedMalformed,
    allPassed: passedTasks === taskScores.length && passedMalformed === malformedResults.length,
  };
}

async function generateWithAnthropicApi(prompt: string, model: string, apiKey: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1600,
      system: `${SURFACE_PROMPT}\n\nRespond with only a single valid \`\`\`kdl surface block (and a second \`\`\`kdl patch block if requested).`,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (data.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("\n");
}

function generateWithClaudeCli(prompt: string, model: string): string {
  const fullPrompt = `${SURFACE_PROMPT}\n\nRespond with only a single valid \`\`\`kdl surface block (and a second \`\`\`kdl patch block if requested).\n\nTask: ${prompt}`;
  return execFileSync("claude", ["-p", fullPrompt, "--model", model], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
}

function parseCliArgs(argv: readonly string[]): { live: boolean; cli: boolean; model: string; minPass: number } {
  const live = argv.includes("--live") || argv.includes("--cli");
  const cli = argv.includes("--cli");
  const modelIdx = argv.indexOf("--model");
  const model = (modelIdx >= 0 ? argv[modelIdx + 1] : undefined) ?? "claude-sonnet-4-5";
  const minIdx = argv.indexOf("--min-pass");
  const minPass = Number((minIdx >= 0 ? argv[minIdx + 1] : undefined) ?? "0.9");
  return { live, cli, model, minPass: Number.isFinite(minPass) ? minPass : 0.9 };
}

async function runSingleLiveTask(
  task: EvalTask,
  opts: { cli: boolean; model: string; apiKey: string },
): Promise<EvalCaseScore> {
  const taskPrompt = task.goldenPatch
    ? `${task.prompt} Also include a second \`patch\` block updating its $data or a node prop.`
    : task.prompt;
  const raw = opts.cli
    ? generateWithClaudeCli(taskPrompt, opts.model)
    : await generateWithAnthropicApi(taskPrompt, opts.model, opts.apiKey);
  const surfaceDsl = extractDslBlock(raw, "surface");
  const patchDsl = task.goldenPatch ? extractDslBlock(raw, "patch") : undefined;
  return scoreSurfaceCandidate(task, surfaceDsl, patchDsl);
}

async function runLiveEval(opts: { cli: boolean; model: string; minPass: number }): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  if (!opts.cli && !apiKey) {
    process.stderr.write("Set ANTHROPIC_API_KEY for --live, or pass --cli to use local Claude Code CLI.\n");
    process.exit(1);
  }
  let passed = 0;
  for (const task of EVAL_TASKS) {
    const score = await runSingleLiveTask(task, { cli: opts.cli, model: opts.model, apiKey });
    if (score.passed) passed += 1;
    const mark = score.passed ? "PASS" : "FAIL";
    const detail = score.reasons.length > 0 ? ` (${score.reasons.join("; ")})` : "";
    process.stdout.write(`[${mark}] ${task.id}${detail}\n`);
  }
  const rate = passed / EVAL_TASKS.length;
  process.stdout.write(`Live eval: ${passed}/${EVAL_TASKS.length} passed (${Math.round(rate * 100)}%).\n`);
  if (rate < opts.minPass) process.exit(1);
}

if (import.meta.main) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.live) {
    await runLiveEval(opts);
  } else {
    const report = runOfflineEval();
    for (const s of report.taskScores) {
      const mark = s.passed ? "PASS" : "FAIL";
      const detail = s.reasons.length > 0 ? ` (${s.reasons.join("; ")})` : "";
      process.stdout.write(`[${mark}] task:${s.id}${detail}\n`);
    }
    for (const m of report.malformedResults) {
      const mark = m.passed ? "PASS" : "FAIL";
      process.stdout.write(`[${mark}] malformed:${m.id} [${m.codes.join(", ")}]\n`);
    }
    process.stdout.write(
      `Offline DSL eval: ${report.passedTasks}/${report.taskScores.length} tasks, ${report.passedMalformed}/${report.malformedResults.length} malformed cases passed.\n`,
    );
    if (!report.allPassed) process.exit(1);
  }
}
