import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readPlan } from "../src/plan.js";

/** The example on canvas page I: a five-phase checkout rewrite at the end of phase 2. */
const checkout = `# Checkout rewrite

Rewrite checkout as three steps behind a feature flag, with no change to the order API.

## 1. Map the cart ✓

- [x] List what the cart page calls
- [x] Note the order API's shape

## 2. Payment service

- [x] PaymentGateway over Stripe
- [x] Retries with idempotency keys

## 3. Checkout UI

- [ ] Cart summary component
- [ ] Payment step on \`PaymentGateway.confirm()\`
  - [ ] Error states from \`PaymentError.kind\`

\`\`\`sh
# not a heading
- [ ] not a step
\`\`\`

## 4. Receipts

- [ ] The payment webhook

## 5. Clean up

- [ ] Remove the old checkout

## Notes

Apple Pay may come in phase 5.
`;

describe("readPlan", () => {
  it("reads the board's five phases: names, which are done, and the steps still open", () => {
    expect(readPlan(checkout)).toEqual({
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Map the cart", done: true, open: [] },
        { number: 2, name: "Payment service", done: true, open: [] },
        {
          number: 3,
          name: "Checkout UI",
          done: false,
          open: [
            "Cart summary component",
            "Payment step on `PaymentGateway.confirm()`",
            "Error states from `PaymentError.kind`",
          ],
        },
        { number: 4, name: "Receipts", done: false, open: ["The payment webhook"] },
        { number: 5, name: "Clean up", done: false, open: ["Remove the old checkout"] },
      ],
    });
  });

  it("takes phases from the heading level where most headings carry checkboxes", () => {
    const plan = [
      "## Milestone A",
      "### Phase 1: Schema",
      "* [X] Tables",
      "### Phase 2 · API",
      "1. [ ] Routes",
      "## Milestone B",
      "### [x] Phase 3: Deploy",
      "### 4) Docs",
      "- ✓ Guide",
    ].join("\n");
    expect(readPlan(plan)).toEqual({
      title: null,
      phases: [
        { number: 1, name: "Schema", done: true, open: [] },
        { number: 2, name: "API", done: false, open: ["Routes"] },
        { number: 3, name: "Deploy", done: true, open: [] },
        { number: 4, name: "Docs", done: true, open: [] },
      ],
    });
  });

  it("reads a plan saved with Windows line endings", () => {
    expect(readPlan(checkout.replaceAll("\n", "\r\n"))).toEqual(readPlan(checkout));
  });

  it("takes the higher level on a tie", () => {
    const plan = "## One\n- [ ] a\n### One, part\n- [ ] b\n## Two\n- [x] c\n### Two, part\n- [x] d\n";
    expect(readPlan(plan).phases.map((p) => p.name)).toEqual(["One", "Two"]);
  });

  it("reads this repository's own plan, whose ticks are ✓ as often as [x]", () => {
    const plan = readPlan(readFileSync(new URL("../../../docs/design/plan.md", import.meta.url), "utf8"));
    expect(plan.title).toBe("Build plan");
    // Most ticked headings are milestones (##) now, so the milestones are the phases.
    expect(plan.phases.slice(0, 2)).toEqual([
      { number: 1, name: "M0 · Foundation", done: true, open: [] },
      {
        number: 2,
        name: "M1 · Daily driver",
        done: false,
        open: [
          "**MM6. Settings** (*Settings · Appearance*, *Settings · Needs you*, page F settings boards).",
          "**MM6c. General:** Launch at login ✓, Open at launch ✓; the `kladler` command, updates and language wait for",
        ],
      },
    ]);
    expect(plan.phases.map((p) => p.name)).toContain("M4 · Handoffs between phases");
  });

  it("is an error, not an empty plan, for a file with no phases", () => {
    expect(() => readPlan("# Notes\n\nJust text, and\n\n- a list without boxes\n")).toThrow("no phases");
    expect(() => readPlan("")).toThrow("no phases");
  });
});
