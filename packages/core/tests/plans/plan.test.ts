import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type PlanDraft, planMarkdown, readPlan } from "../../src/plans/plan.js";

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

  it("numbers phases by their place, and says which number a heading has when that is another", () => {
    const { phases } = readPlan("## 0. Readme\n- [ ] a\n\n## Phase 2: Cart\n- [ ] b\n\n## Ship\n- [ ] c\n");
    expect(phases.map((p) => [p.number, p.name, p.headed])).toEqual([
      [1, "Readme", 0],
      [2, "Cart", undefined],
      [3, "Ship", undefined],
    ]);
  });

  it("reads a plan saved with Windows line endings", () => {
    expect(readPlan(checkout.replaceAll("\n", "\r\n"))).toEqual(readPlan(checkout));
  });

  it("takes the higher level on a tie", () => {
    const plan = "## One\n- [ ] a\n### One, part\n- [ ] b\n## Two\n- [x] c\n### Two, part\n- [x] d\n";
    expect(readPlan(plan).phases.map((p) => p.name)).toEqual(["One", "Two"]);
  });

  it("reads this repository's own plan, whose ticks are ✓ as often as [x]", () => {
    const done = readPlan(readFileSync(new URL("../../../../docs/design/plan-done.md", import.meta.url), "utf8"));
    expect(done.title).toBe("Finished build plan");
    // Finished sections live in plan-done.md (AS4), so M0, M1 and M4 stay stable while plan.md holds active work.
    expect(done.phases.slice(0, 2)).toMatchObject([
      { number: 1, name: "M0 · Foundation", done: true, open: [] },
      { number: 2, name: "M1 · Daily driver", done: true, open: [] },
    ]);
    expect(done.phases.map((p) => p.name)).toContain("M4 · Handoffs between phases");

    const active = readPlan(readFileSync(new URL("../../../../docs/design/plan.md", import.meta.url), "utf8"));
    expect(active.title).toBe("Build plan");
    expect(active.phases.length).toBeGreaterThan(0);
  });

  it("is an error, not an empty plan, for a file with no phases", () => {
    expect(() => readPlan("# Notes\n\nJust text, and\n\n- a list without boxes\n")).toThrow("no phases");
    expect(() => readPlan("")).toThrow("no phases");
  });
});

describe("planMarkdown", () => {
  const draft = (phases: PlanDraft["phases"], over: Partial<PlanDraft> = {}): PlanDraft => ({
    ...{ name: "Checkout rewrite", goal: null, phases },
    ...over,
  });

  it("writes the name, the goal on one line, and a numbered heading with boxes per phase", () => {
    const phases = [
      { name: "Map the cart", steps: ["List what reads the cart", "Write docs/cart.md"] },
      { name: "Payment service", steps: ["Retry a failed charge"] },
    ];
    expect(planMarkdown(draft(phases, { goal: "One page,\n## with payments apart " }))).toBe(`# Checkout rewrite

Goal: One page, ## with payments apart

## 1. Map the cart

- [ ] List what reads the cart
- [ ] Write docs/cart.md

## 2. Payment service

- [ ] Retry a failed charge
`);
  });

  it("reads back as the same phases, whatever marks the texts were pasted with", () => {
    const names: [written: string, read: string][] = [
      ["## 2. Map the cart ✓", "Map the cart"],
      ["✓ Phase 3: Pay", "Pay"],
      ["[x] Ship\nit", "Ship it"],
      ["3.5 upgrade", "3.5 upgrade"],
      ["#123 fix", "#123 fix"],
      ["Phase 2 cleanup", "Phase 2 cleanup"],
      ["Port to C ##", "Port to C"],
      ["```sh", "```sh"],
    ];
    const plan = readPlan(planMarkdown(draft(names.map(([name]) => ({ name, steps: ["1. Do\n- [x] it", " "] })))));
    expect(plan).toEqual({
      title: "Checkout rewrite",
      phases: names.map(([, name], i) => ({ number: i + 1, name, done: false, open: ["Do - [x] it"] })),
    });
  });

  it("gives a phase without steps its name as one, and leaves out an empty phase", () => {
    const plan = readPlan(
      planMarkdown(
        draft([
          { name: "Map the cart", steps: [""] },
          { name: " ", steps: [""] },
          { name: "Pay", steps: [] },
        ]),
      ),
    );
    expect(plan.phases.map((p) => [p.number, p.name, p.open])).toEqual([
      [1, "Map the cart", ["Map the cart"]],
      [2, "Pay", ["Pay"]],
    ]);
  });

  it("refuses a plan without a name or phases, and steps under no name", () => {
    const pay = { name: "Pay", steps: ["Retry"] };
    expect(() => planMarkdown(draft([pay], { name: " # " }))).toThrow("The plan has no name");
    expect(() => planMarkdown(draft([{ name: "", steps: [""] }]))).toThrow("The plan has no phases");
    expect(() => planMarkdown(draft([pay, { name: "✓", steps: ["Tick"] }]))).toThrow("Phase 2 has steps but no name");
  });
});
