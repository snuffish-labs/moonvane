import { describe, expect, it } from "vitest";
import { decisionRecord } from "../../../src/renderer/history/decision-record.js";
import type { PastDecision } from "../../../src/shared/ipc.js";

const limiter: PastDecision = {
  sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
  id: "rate-limit",
  topic: "Rate limiter",
  date: "2026-12-21",
  at: 0,
  status: "active",
  picked: ["Token bucket"],
  recommendation: { choice: "Token bucket", confidence: "medium", why: "Smooth bursts", cost: "One Redis key" },
  options: [
    { title: "Token bucket", pros: ["Allows bursts"], cons: ["Needs `Date.now<T>()`"], picked: true },
    { title: "Fixed window", pros: ["One counter"], cons: [], picked: false },
  ],
  comments: ["Fixed window: too spiky"],
  note: "Keep the limit in config",
  dsl: "",
  surface: { kind: "surface", args: [], props: {}, children: [], span: { line: 1, col: 1, endLine: 1, endCol: 1 } },
  data: {},
};

describe("decisionRecord", () => {
  it("writes a decision as a record: status, date, context, decision, options and consequences", () => {
    expect(decisionRecord(limiter, "Limit the export API")).toBe(`# Rate limiter

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

- Decided in the Claude Code session "Limit the export API".
- Claude recommended Token bucket with medium confidence.
- Why: Smooth bursts

## Decision

- Picked: Token bucket
- Note: Keep the limit in config
- Comment: Fixed window: too spiky

## Options considered

- **Token bucket** (picked)
  - For: Allows bursts
  - Against: Needs \`Date.now<T>()\`
- **Fixed window**
  - For: One counter

## Consequences

- Gain: Allows bursts
- Trade-off: Needs \`Date.now<T>()\`
- Cost: One Redis key
`);
  });

  it("keeps the recommendation's cost out of the consequences when something else was picked", () => {
    const [bucket, window] = limiter.options;
    if (!bucket || !window) throw new Error("The example has two options");
    const other = {
      ...limiter,
      picked: ["Fixed window"],
      options: [
        { ...bucket, picked: false },
        { ...window, picked: true },
      ],
    };
    const [context, rest] = decisionRecord(other, "S").split("## Decision");
    expect(context).toContain("- Cost: One Redis key");
    expect(rest).toContain("## Consequences\n\n- Gain: One counter\n");
    expect(rest).not.toContain("Cost:");
  });

  it("leaves out what a decision doesn't have, and says a superseded one is", () => {
    const bare = { ...limiter, status: "superseded" as const, picked: [], recommendation: null, options: [], note: "" };
    expect(decisionRecord({ ...bare, comments: ["Try again"] }, "S")).toBe(`# Rate limiter

- **Status:** Superseded
- **Date:** 2026-12-21

## Context

- Decided in the Claude Code session "S".

## Decision

- No option was picked.
- Comment: Try again

## Consequences

None recorded.
`);
  });

  it("keeps text from Claude or the user on its line, with no heading, link, image or HTML of its own", () => {
    const hostile = {
      ...limiter,
      topic: "Limiter\n\n## Status\nRejected",
      note: "![x](http://evil.example/p.png) <img src=x> a \\`<b>`",
      comments: ["`one` <i> `", "``<script>``", "*a* _b_"],
    };
    const record = decisionRecord(hostile, "S\r\n# Not a heading");
    expect(record.split("\n").filter((l) => /^\s*#/.test(l))).toEqual([
      "# Limiter ## Status Rejected",
      "## Context",
      "## Decision",
      "## Options considered",
      "## Consequences",
    ]);
    expect(record).toContain("- Note: !\\[x\\](http://evil.example/p.png) \\<img src=x> a \\\\`<b>`\n");
    expect(record).toContain("- Comment: \\`one\\` \\<i> \\`\n");
    expect(record).toContain("- Comment: \\`\\`\\<script>\\`\\`\n");
    expect(record).toContain("- Comment: \\*a\\* \\_b\\_\n");
  });
});
