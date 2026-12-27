// The six subagents of the boards SG-*, as a session says them (docs/design/boards/README.md).

import type { Card, SubagentInfo, SubagentStep } from "@moonvane/core/protocol";
import { cartHello } from "../../src/renderer/example/cart.js";

type Say = Pick<SubagentInfo, "id" | "description" | "status"> & Partial<SubagentInfo> & { secs: number };

const tool = (id: string, name: string, detail: string, status: "running" | "done" = "done"): SubagentStep => ({
  ...{ kind: "tool", id, name, detail, status },
});
const text = (said: string): SubagentStep => ({ kind: "text", text: said });

function agentsOf(now: number): SubagentInfo[] {
  const of = ({ secs, ...over }: Say): SubagentInfo => ({
    ...{ toolUseId: null, parentId: null, agentType: "Explore", prompt: null, background: false, summary: null },
    ...{ startedAt: now - secs * 1000, endedAt: over.status === "running" ? null : now },
    ...{ tokens: 6_000, toolUses: 3, result: null, steps: [], droppedSteps: 0 },
    ...over,
  });
  return [
    of({
      ...{ id: "vat", description: "Run the VAT tests", status: "failed", secs: 44, agentType: "general-purpose" },
      summary: "npm test ended with exit code 1: the database wasn't running.",
    }),
    of({
      ...{ id: "money", description: "Find every place that shows money", status: "completed", secs: 130 },
      ...{ toolUses: 21, tokens: 24_000 },
      prompt: "List every file that shows an amount to a customer. Say for each if it rounds by itself.",
      steps: [
        tool("m1", "Grep", "formatMoney"),
        tool("m2", "Read", "src/cart/total.ts"),
        tool("m3", "Read", "src/orders/receipt.tsx"),
        text("The receipt and the refund add up lines that are already rounded."),
        tool("m4", "Read", "src/orders/refund.ts"),
      ],
      result:
        "Found 6 places. Two of them round by themselves.\n\nThe cart, the checkout, the email and the invoice take the total they are given. The receipt and the refund are the two to change.",
    }),
    of({
      ...{ id: "email", description: "Read the email template", status: "completed", secs: 31, parentId: "money" },
      result: "It prints the total it is given and never rounds.",
    }),
    of({
      ...{ id: "found", description: "Check the receipts it found", status: "running", secs: 52, parentId: "money" },
      steps: [tool("f1", "Grep", "formatMoney", "running")],
    }),
    of({
      ...{ id: "refunds", description: "Check that refunds use the shared lines", status: "running", secs: 64 },
      ...{ toolUses: 9, tokens: 18_000, prompt: "See if a refund uses the lines of the order." },
      steps: [
        tool("r1", "Grep", "splitVat"),
        tool("r2", "Read", "src/orders/lines.ts"),
        text("Refunds read the lines from the order, so they follow the new rounding."),
        tool("r3", "Grep", "roundTotal in src/orders"),
        text("One path still rounds by itself: a refund of a single line. I'm reading it now."),
        tool("r4", "Read", "src/orders/refund.ts", "running"),
      ],
    }),
    of({
      ...{ id: "move", description: "Move refunds to the shared lines", status: "running", secs: 108 },
      ...{ agentType: "general-purpose", toolUses: 14, tokens: 31_000 },
    }),
  ];
}

const edit: Card = {
  ...{ id: "edit", kind: "approval", tool: "Edit", detail: "src/orders/refund.ts", rule: null, agent: "move" },
  change: { path: "src/orders/refund.ts", isNew: false, lines: [] },
};

/** The cart's session with the boards' agents; `waits` has one of them ask. */
export const agentsHello = (now: number, waits: boolean) => ({
  ...{ ...cartHello(now, true), subagents: agentsOf(now) },
  cards: waits ? [edit] : [],
});
