// Offline DSL authoring regression corpus and opt-in live Claude authoring eval harness (`npm run eval:dsl`).

import { execFileSync } from "node:child_process";
import {
  CODE_DRAWING_PROMPT,
  formatLiveAction,
  formatSurfaceDiagnostics,
  promptWithSubscription,
  SURFACE_PROMPT,
} from "@moonvane/core";
import {
  applySurfacePatch,
  type DslNode,
  extractSurfaceSummary,
  type JsonObject,
  type JsonValue,
  parseAndValidateSurface,
  parsePatch,
  parseReply,
  type SurfaceReply,
  type SurfaceSlot,
  serializeReply,
} from "@moonvane/dsl";

export type EvalTask = {
  id: string;
  prompt: string;
  requiredPrimitives: readonly string[];
  /** Every slot that is a sound choice for the task; any of them passes. */
  expectedSlots?: readonly SurfaceSlot[];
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

/** An open surface, a live `emit(...)` click on it, and what Claude must do about it in one `patch` block. */
export type LiveActionTask = {
  id: string;
  surfaceDsl: string;
  data: JsonObject;
  action: string;
  payload?: JsonValue;
  ui?: JsonObject;
  prompt: string;
  goldenPatch: string;
};

/** A question as a user asks it, with nothing about surfaces, to see whether Claude shows the answer by itself. */
export type AnswerTask = {
  id: string;
  prompt: string;
  /** Primitives that show this answer; any one passes. Empty when the answer belongs in the chat alone. */
  shownWith: readonly string[];
  /** Asked in a session where drawings with code are on. */
  code?: true;
  goldenAnswer: string;
};

export type AnswerScore = LiveActionScore;

export type LiveActionScore = {
  id: string;
  passed: boolean;
  reasons: string[];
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
  actionScores: LiveActionScore[];
  answerScores: AnswerScore[];
  malformedResults: { id: string; passed: boolean; codes: string[]; formatted: string }[];
  passedTasks: number;
  passedActions: number;
  passedAnswers: number;
  passedMalformed: number;
  allPassed: boolean;
};

export const EVAL_TASKS: readonly EvalTask[] = [
  {
    id: "decision-medium",
    prompt:
      "Ask the user to pick between Token Bucket and Fixed Window rate limiting at medium confidence with pros, cons, and a recommendation.",
    requiredPrimitives: ["surface", "recommend", "options", "option", "text"],
    expectedSlots: ["stage"],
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
    // A non-blocking default reads as well inline in the chat as on the stage; the prompt leaves placement to Claude.
    expectedSlots: ["stage", "inline"],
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
      "Present two mixable MoonVane-kit header mockups with swappable top/meta parts, editable copy, custom tokens, a source file on each mockup, and a scoring matrix that starts from your own scores in $data.scores.",
    requiredPrimitives: ["surface", "recommend", "tokens", "options", "option", "frame", "part", "matrix"],
    expectedSlots: ["stage"],
    expectedWait: true,
    expectedConfidence: "medium",
    initialData: { scores: { tall: [4, 2], compact: [3, 5] } },
    goldenDsl: `
      surface "header-mockup" title="Workspace header" slot=stage wait=true {
        recommend "compact" confidence=medium why="Saves vertical space."
        tokens { --density "1" }
        options layout=columns mixable=true {
          option "tall" title="Two-row header" {
            frame id="tall-frame" kit=kladler width=360 source="src/renderer/window/Sidebar.tsx" {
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
            frame id="compact-frame" kit=kladler width=360 source="src/renderer/window/Sidebar.tsx:40" {
              part "top" {
                bar density=compact {
                  text id="compact-title" "Workspaces" role=heading editable=true
                  spacer
                  button id="compact-new" label="New" variant=primary editable=true
                }
              }
              part "meta" source="src/renderer/window/Counts.tsx:8" {
                badge "Compact" tone=ok
              }
            }
          }
        }
        matrix criteria=["Clarity", "Density"] scale=5 scores=$data.scores
      }
    `,
    sampleReply: {
      surfaceId: "header-mockup",
      pick: ["compact"],
      mix: { top: "compact", meta: "tall" },
      edits: [{ target: "compact-title", before: "Workspaces", after: "Sessions" }],
      pins: [{ target: "compact-frame", x: 72.5, y: 10, note: "More room here" }],
      tokens: { "--density": "0.9" },
      sources: {
        "compact-title": "src/renderer/window/Sidebar.tsx:40",
        "compact-frame": "src/renderer/window/Sidebar.tsx:40",
        "tall-frame": "src/renderer/window/Sidebar.tsx",
      },
    },
  },
  {
    id: "live-telemetry-dashboard",
    prompt:
      "Build a non-blocking live CI dashboard using sparklines, a filterable table bound to $ui.q, an each loop rendering list rows over $data.alerts, and a progress bar.",
    requiredPrimitives: ["surface", "state", "sparkline", "input", "table", "each", "row", "progress"],
    expectedSlots: ["stage"],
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
    id: "architecture-diagram",
    prompt:
      "Show a non-blocking diagram of how a request goes from the client through an API to a cache, and to the database when the cache misses, so I can comment on it.",
    requiredPrimitives: ["surface", "diagram"],
    expectedSlots: ["stage", "inline", "pane"],
    expectedWait: false,
    goldenDsl: `
      surface "request-path" title="Request path" slot=stage wait=false {
        diagram id="path" label="How a request is answered" """
flowchart LR
  client([Client]) --> api[API]
  api --> cache{In cache?}
  cache -->|yes| client
  cache -->|no| db[(Database)]
  db --> api
"""
      }
    `,
  },
  {
    id: "build-history-charts",
    prompt:
      "Show a non-blocking chart of the passed and failed builds per day held in $data.builds, with both columns on one scale.",
    requiredPrimitives: ["surface", "chart"],
    expectedSlots: ["stage", "inline", "pane"],
    expectedWait: false,
    initialData: {
      builds: [
        { day: "Mon", passed: 42, failed: 6 },
        { day: "Tue", passed: 51, failed: 4 },
      ],
    },
    goldenDsl: `
      surface "build-history" title="Builds this week" slot=stage wait=false {
        chart kind=bar from=$data.builds x="day" series=["passed", "failed"] label="Builds a day"
      }
    `,
  },
  {
    id: "drawing-lock-and-key",
    prompt:
      "Draw a non-blocking picture of how a pin tumbler lock works, with a button for no key and one for the right key, so I can see the pins line up.",
    requiredPrimitives: ["surface", "drawing"],
    expectedSlots: ["stage", "inline", "pane"],
    expectedWait: false,
    goldenDsl: `
      surface "lock" title="How a pin lock opens" slot=stage wait=false {
        state { key="none" }
        tabs bind=$ui.key items=["none", "right"]
        drawing label="Pins at the shear line" alt="Two pins in a lock: without a key they block the barrel, with the right key they meet at its edge" """
<svg viewBox="0 0 480 160" stroke="line-control">
  <rect x="20" y="70" width="440" height="70" rx="6" fill="surface-high"/>
  <line x1="20" y1="70" x2="460" y2="70" stroke="accent" stroke-width="2"/>
  <g show="$ui.key == 'none'" fill="series-1"><rect x="160" y="50" width="20" height="50"/><rect x="260" y="50" width="20" height="60"/></g>
  <g show="$ui.key == 'right'" fill="done"><rect x="160" y="70" width="20" height="50"/><rect x="260" y="70" width="20" height="60"/></g>
  <text x="30" y="30" font-size="13" fill="fg-2" stroke="none">The barrel turns when no pin crosses the line</text>
</svg>
"""
      }
    `,
  },
  {
    id: "shiki-code-diff-review",
    prompt:
      "Create a blocking code review surface with a disclosure section containing Shiki-highlighted TypeScript code and a unified diff with line numbers enabled.",
    requiredPrimitives: ["surface", "disclosure", "code", "diff"],
    expectedSlots: ["stage"],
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
      "Author a blocking revision v2 mockup of a billing card for user review that replaces billing-v1, includes an editable card title, bar sparkline, and editable primary CTA button.",
    requiredPrimitives: ["surface", "frame", "card", "sparkline", "button"],
    expectedSlots: ["stage"],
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
      "Create an inline blocking approval surface for running a high-risk Bash command, shown in a `code` block, with Allow once and Deny actions.",
    requiredPrimitives: ["surface", "approval", "code", "button"],
    expectedSlots: ["inline"],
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
    id: "data-bound-approval",
    prompt:
      "Create an inline blocking approval surface for the Bash command held in $data.command, shown in a `code` block bound to that data rather than copied, with Allow once and Deny actions.",
    requiredPrimitives: ["surface", "approval", "code", "button"],
    expectedSlots: ["inline"],
    expectedWait: true,
    initialData: { command: "rm -rf dist && npm run build" },
    goldenDsl: `
      surface "approve-build" title="Approve Bash" slot=inline wait=true {
        approval tool="Bash" risk=medium {
          code lang=sh value=$data.command
          hstack gap=sm {
            button label="Allow once" variant=primary kbd="1" on-click=emit("allow")
            button label="Deny" variant=danger kbd="2" on-click=emit("deny")
          }
        }
      }
    `,
  },
  {
    id: "interactive-settings-form",
    prompt:
      "Build a blocking configuration surface with state defaults, toggle, select, slider, and a conditional when block.",
    requiredPrimitives: ["surface", "state", "toggle", "select", "slider", "when"],
    expectedSlots: ["stage"],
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

export const LIVE_ACTION_TASKS: readonly LiveActionTask[] = [
  {
    id: "surface-event-rerun",
    surfaceDsl: `
      surface "ci-run" title="Test run" slot=stage wait=false {
        state { tab="all" }
        vstack gap=sm {
          tabs bind=$ui.tab items=["all", "failed"]
          progress id="run-progress" value=$data.done max=$data.total label="Suites"
          button id="rerun" "Re-run failed" variant=primary on-click=emit("rerun-failed", $data.failedCount)
        }
      }
    `,
    data: { done: 14, total: 16, failedCount: 2 },
    action: "rerun-failed",
    payload: 2,
    ui: { tab: "failed" },
    prompt:
      "You restarted the 2 failed suites. Clear the failed count, say in the progress label that the 2 suites are re-running, and remove the Re-run failed button while they run.",
    goldenPatch: `
      patch "ci-run" {
        data /failedCount = 0
        set @run-progress.label "Re-running 2 failed suites"
        remove @rerun
      }
    `,
  },
];

export const ANSWER_TASKS: readonly AnswerTask[] = [
  {
    id: "answer-computes",
    prompt:
      "Give me something to play with: a ball thrown at 20 m/s. I want a slider for the launch angle and to see the path, the highest point and how far it lands.",
    shownWith: ["sandbox"],
    code: true,
    goldenAnswer: `45° throws it the farthest, 41 metres.
\`\`\`kdl
surface "throw" title="A ball thrown at 20 m/s" slot=stage wait=false {
  sandbox label="Its path" """
<label>Angle <input id="angle" type="range" min="5" max="85" value="45"></label> <output id="far"></output>
<script>
  const draw = () => { far.value = Math.round(40.8 * Math.sin(angle.value * Math.PI / 90)) + " m"; };
  angle.oninput = draw;
  draw();
</script>
"""
}
\`\`\``,
  },
  {
    id: "answer-picture-not-code",
    prompt: "How does a heap keep its smallest item on top?",
    shownWith: ["drawing", "diagram"],
    code: true,
    goldenAnswer: `No parent is larger than its children, so the smallest has to be on top.
\`\`\`kdl
surface "heap" title="How a heap is ordered" slot=stage wait=false {
  drawing label="Smallest on top" alt="2 on top, with 5 and 4 under it" """
<svg viewBox="0 0 480 140" font-size="14" text-anchor="middle" stroke="line-control">
  <path d="M240 40 L160 100 M240 40 L320 100"/>
  <g fill="surface-high"><circle cx="240" cy="40" r="18"/><circle cx="160" cy="100" r="18"/><circle cx="320" cy="100" r="18"/></g>
  <g stroke="none"><text x="240" y="45">2</text><text x="160" y="105">5</text><text x="320" y="105">4</text></g>
</svg>
"""
}
\`\`\``,
  },
  {
    id: "answer-pull-request-list",
    prompt: `List my active pull requests. You ran the command and got:
!412 Add CSV export, into main, opened Dec 18
!409 Fix the login redirect, into main, opened Dec 17, draft
!405 Cache the price list, into main, opened Dec 15
!398 Split the import job, into feature/import, opened Dec 11`,
    shownWith: ["table", "row"],
    goldenAnswer: `You have 4 active pull requests, and one is a draft.
\`\`\`kdl
surface "my-prs" title="Your active pull requests" slot=stage wait=false {
  table from=$data.prs cols=["PR", "Title", "Target", "Opened", "State"]
}
\`\`\``,
  },
  {
    id: "answer-comparison",
    prompt:
      "How do SQLite, Postgres and Redis differ in durability, how many can write at once, and what it takes to run them?",
    shownWith: ["table", "card", "row"],
    goldenAnswer: `Postgres is the only one of the three that is both durable by default and takes many writers.
\`\`\`kdl
surface "stores" title="SQLite, Postgres and Redis" slot=stage wait=false {
  table from=$data.stores cols=["Store", "Durability", "Writers", "To run it"]
}
\`\`\``,
  },
  {
    id: "answer-flow",
    prompt: `How does a login get from the form to a session here? You read the code: LoginForm posts to /login, the auth
service checks the password against the users table, a wrong one goes back to the form, and a right one creates a
session row and sets a cookie.`,
    shownWith: ["diagram"],
    goldenAnswer: `The auth service decides: only a right password creates a session and sets the cookie.
\`\`\`kdl
surface "login-flow" title="From the form to a session" slot=stage wait=false {
  diagram id="flow" label="Login" """
flowchart LR
  form[LoginForm] --> auth{Password right?}
  auth -->|no| form
  auth -->|yes| session[(Session row)]
  session --> cookie([Cookie set])
"""
}
\`\`\``,
  },
  {
    id: "answer-illustration",
    prompt:
      "Show me how binary search finds 37 in 3, 8, 12, 19, 23, 37, 41. Animate it, so I can watch low, mid and high move.",
    shownWith: ["drawing"],
    goldenAnswer: `Two looks are enough: 19 is too low, and then 37 is in the middle of what is left.
\`\`\`kdl
surface "binary-search" title="Finding 37" slot=stage wait=false {
  drawing label="Where mid looks" alt="Seven numbers in a row, and a mark that moves from 19 to 37" """
<svg viewBox="0 0 490 100" font-family="mono" font-size="14" text-anchor="middle">
  <rect x="352" y="20" width="66" height="40" rx="6" fill="pick-surface" stroke="accent">
    <animate attributeName="x" values="212;212;352" dur="4s" calcMode="discrete"/>
  </rect>
  <text x="35" y="45" fill="fg-2">3</text><text x="105" y="45" fill="fg-2">8</text><text x="175" y="45" fill="fg-2">12</text>
  <text x="245" y="45" fill="fg">19</text><text x="315" y="45" fill="fg">23</text><text x="385" y="45" fill="fg">37</text><text x="455" y="45" fill="fg">41</text>
</svg>
"""
}
\`\`\``,
  },
  {
    id: "answer-one-fact",
    prompt: "Which port does the dev server use? You read vite.config.ts and it says server.port is 5173.",
    shownWith: [],
    goldenAnswer: "Port 5173, set in `vite.config.ts`.",
  },
  {
    id: "answer-commit-message",
    prompt: "Write a commit message for a change that retries a failed upload three times before it shows an error.",
    shownWith: [],
    goldenAnswer: "```text\nRetry a failed upload three times before showing an error\n```",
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
    id: "drawing-with-a-script",
    kind: "surface",
    dsl: 'surface "bad-svg" title="Bad" { drawing alt="A box" """<svg viewBox="0 0 9 9"><script>alert(1)</script></svg>""" }',
    expectedCode: "invalid-drawing",
    expectedHintFragment: "no scripts",
  },
  {
    id: "drawing-with-a-hex-colour",
    kind: "surface",
    dsl: 'surface "bad-svg" title="Bad" { drawing alt="A box" """<svg viewBox="0 0 9 9"><rect width="9" height="9" fill="#c6a0f6"/></svg>""" }',
    expectedCode: "invalid-drawing",
    expectedHintFragment: "role tokens",
  },
  {
    id: "drawing-with-a-style",
    kind: "surface",
    dsl: 'surface "bad-svg" title="Bad" { drawing alt="A box" """<svg viewBox="0 0 9 9"><rect width="9" height="9" style="fill: red"/></svg>""" }',
    expectedCode: "invalid-drawing",
    expectedHintFragment: "looks are attributes",
  },
  {
    id: "drawing-without-alt",
    kind: "surface",
    dsl: 'surface "bad-svg" title="Bad" { drawing """<svg viewBox="0 0 9 9"><rect width="9" height="9"/></svg>""" }',
    expectedCode: "missing-alt",
    expectedHintFragment: "what the drawing shows",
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

/** Extracts the final `surface` or `patch` DSL block from fenced or raw LLM output. */
export function extractDslBlock(raw: string, rootKind: "surface" | "patch" = "surface"): string {
  const fenceRe = /```[\w-]*[ \t]*\n([\s\S]*?)```/g;
  let lastMatch: string | null = null;
  for (const match of raw.matchAll(fenceRe)) {
    const body = (match[1] ?? "").trim();
    if (body.startsWith(`${rootKind} `) || body.startsWith(`${rootKind}"`)) lastMatch = body;
  }
  if (lastMatch !== null) return lastMatch;
  const idx = raw.lastIndexOf(`${rootKind} "`);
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
  if (applied.diagnostics.length > 0) {
    reasons.push(`patched surface invalid: ${formatSurfaceDiagnostics(applied.diagnostics)}`);
    return false;
  }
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

  const slotMatch = task.expectedSlots === undefined || task.expectedSlots.includes(summary.slot);
  if (!slotMatch) reasons.push(`expected slot=${task.expectedSlots?.join("|")}, got ${summary.slot}`);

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

/** The `surface-event` line Claude reads when the user clicks the task's `emit(...)` button. */
export function liveActionEvent(task: LiveActionTask): string {
  const surface = parseAndValidateSurface(task.surfaceDsl).surface;
  if (!surface?.id) throw new Error(`Live action task "${task.id}" has no valid surface.`);
  return formatLiveAction(surface.id, task.action, task.payload, task.ui);
}

type SurfaceState = { surface: DslNode; data: JsonObject };

function nodesById(node: DslNode, out = new Map<string, DslNode>()): Map<string, DslNode> {
  if (node.id) out.set(node.id, node);
  for (const child of node.children) nodesById(child, out);
  return out;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function missedDataEffects(before: SurfaceState, golden: SurfaceState, candidate: SurfaceState): string[] {
  return Object.keys(golden.data)
    .filter((key) => !sameJson(golden.data[key], before.data[key]) && !sameJson(candidate.data[key], golden.data[key]))
    .map((key) => `expected $data.${key} = ${JSON.stringify(golden.data[key])}`);
}

function missedNodeEffects(before: SurfaceState, golden: SurfaceState, candidate: SurfaceState): string[] {
  const goldenNodes = nodesById(golden.surface);
  const candidateNodes = nodesById(candidate.surface);
  const missed: string[] = [];
  for (const [id, node] of nodesById(before.surface)) {
    const goldenNode = goldenNodes.get(id);
    const candidateNode = candidateNodes.get(id);
    if (!goldenNode) {
      if (candidateNode) missed.push(`expected @${id} removed`);
      continue;
    }
    for (const prop of Object.keys(goldenNode.props)) {
      if (sameJson(goldenNode.props[prop], node.props[prop])) continue;
      if (!candidateNode || sameJson(candidateNode.props[prop], node.props[prop])) {
        missed.push(`expected @${id}.${prop} changed`);
      }
    }
  }
  return missed;
}

function applyPatchDsl(before: SurfaceState, patchDsl: string): SurfaceState | null {
  const patch = parsePatch(patchDsl).patch;
  return patch ? applySurfacePatch(before.surface, before.data, patch) : null;
}

/**
 * Scores Claude's answer to a `surface-event`: one `patch` block for the open surface whose every target exists,
 * that has each effect of the task's golden patch (the same `$data` values, the same nodes removed, the same props
 * changed to any value), and leaves a surface that still validates.
 */
export function scoreLiveActionCandidate(task: LiveActionTask, patchDsl: string): LiveActionScore {
  const reasons: string[] = [];
  const surface = parseAndValidateSurface(task.surfaceDsl).surface;
  const before = surface ? { surface, data: task.data } : null;
  const golden = before ? applyPatchDsl(before, task.goldenPatch) : null;
  if (!before || !golden) throw new Error(`Live action task "${task.id}" needs a valid surface and golden patch.`);
  const parsed = parsePatch(patchDsl);
  if (!parsed.patch || parsed.diagnostics.length > 0) {
    reasons.push(`patch parse failed: ${formatSurfaceDiagnostics(parsed.diagnostics)}`);
    return { id: task.id, passed: false, reasons };
  }
  if (parsed.patch.surfaceId !== before.surface.id) {
    reasons.push(`patch targets "${parsed.patch.surfaceId}", expected "${before.surface.id}"`);
  }
  const applied = applySurfacePatch(before.surface, before.data, parsed.patch);
  if (applied.diagnostics.length > 0) {
    reasons.push(`patched surface invalid: ${formatSurfaceDiagnostics(applied.diagnostics)}`);
    return { id: task.id, passed: false, reasons };
  }
  if (applied.missing.length > 0) reasons.push(`patch missing targets: ${applied.missing.join(", ")}`);
  reasons.push(...missedDataEffects(before, golden, applied), ...missedNodeEffects(before, golden, applied));
  return { id: task.id, passed: reasons.length === 0, reasons };
}

const MARKDOWN_TABLE = /^\s*\|?\s*:?-{3,}:?\s*\|/m;
/** A takeaway is a line or two; past this the chat says again what the surface shows. */
const MAX_TAKEAWAY = 400;

/** Scores whether Claude showed an answer that has a shape, left the chat to its takeaway, and drew nothing else. */
export function scoreAnswerCandidate(task: AnswerTask, raw: string): AnswerScore {
  const reasons: string[] = [];
  const dsl = extractDslBlock(raw, "surface");
  const shown = dsl.startsWith("surface ");
  if (task.shownWith.length === 0) {
    if (shown) reasons.push("opened a surface for an answer that belongs in the chat");
    return { id: task.id, passed: !shown, reasons };
  }
  const chat = raw.replace(/```[\s\S]*?```/g, "").trim();
  if (MARKDOWN_TABLE.test(chat)) reasons.push("wrote a Markdown table in the chat");
  if (!shown) {
    reasons.push("answered without a surface");
    return { id: task.id, passed: false, reasons };
  }
  if (chat.length > MAX_TAKEAWAY) reasons.push(`wrote ${chat.length} characters in the chat beside the surface`);
  const validated = parseAndValidateSurface(dsl);
  if (!validated.valid || !validated.surface) {
    reasons.push(`validation failed: ${formatSurfaceDiagnostics(validated.diagnostics)}`);
    return { id: task.id, passed: false, reasons };
  }
  const kinds = new Set<string>();
  collectKinds(validated.surface, kinds);
  if (!task.shownWith.some((kind) => kinds.has(kind))) reasons.push(`expected one of ${task.shownWith.join(", ")}`);
  if (extractSurfaceSummary(validated.surface).wait) reasons.push("the surface waits for a reply nobody asked for");
  return { id: task.id, passed: reasons.length === 0, reasons };
}

/** Runs the deterministic offline regression suite over all golden archetypes and malformed edge cases. */
export function runOfflineEval(): OfflineEvalReport {
  const taskScores = EVAL_TASKS.map((t) => scoreSurfaceCandidate(t, t.goldenDsl, t.goldenPatch));
  const actionScores = LIVE_ACTION_TASKS.map((t) => scoreLiveActionCandidate(t, t.goldenPatch));
  const answerScores = ANSWER_TASKS.map((t) => scoreAnswerCandidate(t, t.goldenAnswer));
  const malformedResults = MALFORMED_CASES.map((c) => {
    const diagnostics = c.kind === "patch" ? parsePatch(c.dsl).diagnostics : parseAndValidateSurface(c.dsl).diagnostics;
    const codes = diagnostics.map((d) => d.code);
    const formatted = formatSurfaceDiagnostics(diagnostics);
    const passed = codes.includes(c.expectedCode) && formatted.includes(c.expectedHintFragment);
    return { id: c.id, passed, codes, formatted };
  });
  const passedTasks = taskScores.filter((s) => s.passed).length;
  const passedActions = actionScores.filter((s) => s.passed).length;
  const passedAnswers = answerScores.filter((s) => s.passed).length;
  const passedMalformed = malformedResults.filter((m) => m.passed).length;
  return {
    taskScores,
    actionScores,
    answerScores,
    malformedResults,
    passedTasks,
    passedActions,
    passedAnswers,
    passedMalformed,
    allPassed:
      passedTasks === taskScores.length &&
      passedActions === actionScores.length &&
      passedAnswers === answerScores.length &&
      passedMalformed === malformedResults.length,
  };
}

const SYSTEM_INSTRUCTIONS = `${SURFACE_PROMPT}\n\nRespond with only valid \`\`\`kdl blocks: a single surface block (and a second patch block if requested), or a single patch block when answering a \`surface-event\`.`;

const NO_TOOLS = `This session has no tools. Where you would call \`surface_open\`, write its \`dsl\` in a \`\`\`kdl block and its \`data\` in a \`\`\`json block. All other text is what the user reads in the chat.`;

type LiveProvider = "api" | "sdk" | "cli";

async function generateWithAnthropicApi(
  prompt: string,
  model: string,
  apiKey: string,
  system: string,
): Promise<string> {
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
      system,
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

function generateWithClaudeCli(prompt: string, model: string, system: string): string {
  const fullPrompt = `${system}\n\nTask: ${prompt}`;
  return execFileSync("claude", ["-p", fullPrompt, "--model", model], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
}

/** What the asks of this run cost at API prices, where the Agent SDK says it. */
let sdkUsd = 0;

async function generateWithAgentSdk(prompt: string, model: string, system: string): Promise<string> {
  return promptWithSubscription({
    prompt: `Task: ${prompt}`,
    systemPrompt: system,
    model,
    onCost: (usd) => {
      sdkUsd += usd;
    },
  });
}

type CliOptions = {
  live: boolean;
  provider: LiveProvider | null;
  models: string[];
  minPass: number;
  taskId: string | undefined;
  verbose: boolean;
};

function flagValue(argv: readonly string[], name: string): string | undefined {
  const idx = argv.indexOf(name);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function modelsOf(argv: readonly string[]): string[] {
  const model = flagValue(argv, "--model");
  const list = flagValue(argv, "--models");
  if (list === undefined) return model === undefined ? [] : [model];
  if (model !== undefined) throw new Error("Pass --model or --models, not both.");
  const models = list
    .split(",")
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
  if (models.length === 0) throw new Error("--models needs at least one model, such as --models sonnet,opus,haiku.");
  return models;
}

/** Reads the eval's flags. `--models` runs the live eval once per model, so it turns the live eval on. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const sdk = argv.includes("--sdk");
  const cli = argv.includes("--cli");
  const live = argv.includes("--live") || sdk || cli || argv.includes("--models");
  const provider: LiveProvider | null = sdk ? "sdk" : cli ? "cli" : null;
  const minRaw = Number(flagValue(argv, "--min-pass") ?? "0.9");
  return {
    live,
    provider,
    models: modelsOf(argv),
    minPass: Number.isFinite(minRaw) ? minRaw : 0.9,
    taskId: flagValue(argv, "--task"),
    verbose: argv.includes("--verbose"),
  };
}

type CaseResult = { id: string; passed: boolean; reasons: string[] };

type ModelRun = { model: string; scores: readonly CaseResult[] };

function passSummary(run: ModelRun): string {
  const passed = run.scores.filter((s) => s.passed).length;
  const total = run.scores.length;
  return `${passed}/${total} (${total === 0 ? 0 : Math.round((passed / total) * 100)}%)`;
}

/** One Markdown table with a PASS or FAIL column per model and a pass-rate row, to compare tiers side by side. */
export function formatModelTable(runs: readonly ModelRun[]): string {
  const ids = runs[0]?.scores.map((s) => s.id) ?? [];
  const lines = [`| Case | ${runs.map((r) => r.model).join(" | ")} |`, `| --- |${" --- |".repeat(runs.length)}`];
  for (const id of ids) {
    const cells = runs.map((r) => (r.scores.find((s) => s.id === id)?.passed ? "PASS" : "FAIL"));
    lines.push(`| ${id} | ${cells.join(" | ")} |`);
  }
  lines.push(`| Passed | ${runs.map(passSummary).join(" | ")} |`);
  return `${lines.join("\n")}\n`;
}

function resolveLiveProvider(explicit: LiveProvider | null): { provider: LiveProvider; apiKey: string } {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (explicit) return { provider: explicit, apiKey };
  if (apiKey) return { provider: "api", apiKey };
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim()) return { provider: "sdk", apiKey: "" };
  process.stderr.write(
    "Set ANTHROPIC_API_KEY for --live, set CLAUDE_CODE_OAUTH_TOKEN / pass --sdk for subscription auth, or pass --cli.\n",
  );
  process.exit(1);
}

async function generateLiveResponse(
  taskPrompt: string,
  provider: LiveProvider,
  model: string,
  apiKey: string,
  system = SYSTEM_INSTRUCTIONS,
): Promise<string> {
  if (provider === "cli") return generateWithClaudeCli(taskPrompt, model, system);
  if (provider === "sdk") return generateWithAgentSdk(taskPrompt, model, system);
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required for API mode.");
  return generateWithAnthropicApi(taskPrompt, model, apiKey, system);
}

type LiveRunOpts = { provider: LiveProvider; model: string; apiKey: string; verbose: boolean };

function printFailedCandidate(id: string, raw: string, opts: LiveRunOpts): void {
  if (opts.verbose) process.stdout.write(`--- ${id} candidate ---\n${raw.trim()}\n--- end ${id} ---\n`);
}

async function runSingleLiveTask(task: EvalTask, opts: LiveRunOpts): Promise<EvalCaseScore> {
  const taskPrompt = task.goldenPatch
    ? `${task.prompt} Also include a second \`patch\` block updating its $data or a node prop.`
    : task.prompt;
  const raw = await generateLiveResponse(taskPrompt, opts.provider, opts.model, opts.apiKey);
  const surfaceDsl = extractDslBlock(raw, "surface");
  const patchDsl = task.goldenPatch ? extractDslBlock(raw, "patch") : undefined;
  const score = scoreSurfaceCandidate(task, surfaceDsl, patchDsl);
  if (!score.passed) printFailedCandidate(task.id, raw, opts);
  return score;
}

async function runSingleLiveAction(task: LiveActionTask, opts: LiveRunOpts): Promise<LiveActionScore> {
  const prompt = [
    `This surface is open, with $data ${JSON.stringify(task.data)}:`,
    "```kdl",
    task.surfaceDsl.trim(),
    "```",
    liveActionEvent(task),
    `${task.prompt} Answer with a single \`patch\` block.`,
  ].join("\n");
  const raw = await generateLiveResponse(prompt, opts.provider, opts.model, opts.apiKey);
  const score = scoreLiveActionCandidate(task, extractDslBlock(raw, "patch"));
  if (!score.passed) printFailedCandidate(task.id, raw, opts);
  return score;
}

async function runSingleLiveAnswer(task: AnswerTask, opts: LiveRunOpts): Promise<AnswerScore> {
  const system = [SURFACE_PROMPT, ...(task.code ? [CODE_DRAWING_PROMPT] : []), NO_TOOLS].join("\n\n");
  const raw = await generateLiveResponse(task.prompt, opts.provider, opts.model, opts.apiKey, system);
  const score = scoreAnswerCandidate(task, raw);
  if (!score.passed) printFailedCandidate(task.id, raw, opts);
  return score;
}

async function runLiveModel(
  tasks: readonly EvalTask[],
  actions: readonly LiveActionTask[],
  answers: readonly AnswerTask[],
  opts: LiveRunOpts,
): Promise<ModelRun> {
  const cases = [
    ...tasks.map((task) => ({ id: task.id, run: () => runSingleLiveTask(task, opts) })),
    ...actions.map((task) => ({ id: task.id, run: () => runSingleLiveAction(task, opts) })),
    ...answers.map((task) => ({ id: task.id, run: () => runSingleLiveAnswer(task, opts) })),
  ];
  const scores: CaseResult[] = [];
  for (const { id, run } of cases) {
    // One refused or rate-limited call fails its case, not the whole run, so the other models still reach the table.
    const score = await run().catch((err: unknown) => ({
      id,
      passed: false,
      reasons: [`error: ${err instanceof Error ? err.message : String(err)}`],
    }));
    scores.push(score);
    const detail = score.reasons.length > 0 ? ` (${score.reasons.join("; ")})` : "";
    process.stdout.write(`[${score.passed ? "PASS" : "FAIL"}] ${opts.model} ${score.id}${detail}\n`);
  }
  const run = { model: opts.model, scores };
  process.stdout.write(`Live eval (${opts.provider}, ${opts.model}): ${passSummary(run)} passed.\n`);
  return run;
}

async function runLiveEval(opts: CliOptions): Promise<void> {
  const { provider, apiKey } = resolveLiveProvider(opts.provider);
  const models = opts.models.length > 0 ? opts.models : [provider === "api" ? "claude-sonnet-4-6" : "sonnet"];
  const tasks = opts.taskId ? EVAL_TASKS.filter((t) => t.id === opts.taskId) : EVAL_TASKS;
  const actions = opts.taskId ? LIVE_ACTION_TASKS.filter((t) => t.id === opts.taskId) : LIVE_ACTION_TASKS;
  const answers = opts.taskId ? ANSWER_TASKS.filter((t) => t.id === opts.taskId) : ANSWER_TASKS;
  if (tasks.length + actions.length + answers.length === 0) {
    process.stderr.write(`Unknown --task "${opts.taskId}".\n`);
    process.exit(1);
  }
  const runs: ModelRun[] = [];
  for (const model of models) {
    runs.push(await runLiveModel(tasks, actions, answers, { provider, model, apiKey, verbose: opts.verbose }));
  }
  if (runs.length > 1) process.stdout.write(formatModelTable(runs));
  if (provider === "sdk") process.stdout.write(`The run cost $${sdkUsd.toFixed(2)}.\n`);
  const belowMin = runs.filter((r) => r.scores.filter((s) => s.passed).length / r.scores.length < opts.minPass);
  if (belowMin.length > 0) process.exit(1);
}

function runOfflineCli(): void {
  const report = runOfflineEval();
  const line = (kind: string, id: string, passed: boolean, detail: string): void => {
    process.stdout.write(`[${passed ? "PASS" : "FAIL"}] ${kind}:${id}${detail}\n`);
  };
  const reasonsOf = (reasons: string[]): string => (reasons.length > 0 ? ` (${reasons.join("; ")})` : "");
  for (const s of report.taskScores) line("task", s.id, s.passed, reasonsOf(s.reasons));
  for (const s of report.actionScores) line("action", s.id, s.passed, reasonsOf(s.reasons));
  for (const s of report.answerScores) line("answer", s.id, s.passed, reasonsOf(s.reasons));
  for (const m of report.malformedResults) line("malformed", m.id, m.passed, ` [${m.codes.join(", ")}]`);
  process.stdout.write(
    `Offline DSL eval: ${report.passedTasks}/${report.taskScores.length} tasks, ${report.passedActions}/${report.actionScores.length} live actions, ${report.passedAnswers}/${report.answerScores.length} answers, ${report.passedMalformed}/${report.malformedResults.length} malformed cases passed.\n`,
  );
  if (!report.allPassed) process.exit(1);
}

if (import.meta.main) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.live) await runLiveEval(opts);
  else runOfflineCli();
}
