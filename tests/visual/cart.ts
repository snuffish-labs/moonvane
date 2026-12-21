import type { UIMessage } from "@tanstack/ai";

// The conversation the CT boards draw: Cart total rounding, a session with two short turns and a long one.

const MIN = 60_000;
type Part = UIMessage["parts"][number];
let calls = 0;
const said = (content: string): Part => ({ type: "text", content });

/** A finished call: its line in the chat, and whether it failed. */
function call(name: string, input: Record<string, string>, failed = false): Part[] {
  const id = `cart-${++calls}`;
  return [
    { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content: "", state: failed ? "error" : "complete" },
  ];
}
const read = (path: string) => call("Read", { file_path: path });
const edit = (path: string) => call("Edit", { file_path: path });
const run = (command: string, failed = false) => call("Bash", { command }, failed);

const asked = (id: string, text: string, startedAt: number, minutes: number | null): UIMessage => ({
  id,
  role: "user",
  parts: [said(text)],
  metadata: {
    mvTurn: { startedAt, ...(minutes === null ? {} : { endedAt: startedAt + minutes * MIN, end: "done" }) },
  },
});

/** What the session says on connecting; `running` leaves the last turn four minutes in, with a test run going. */
export function cartHello(now: number, running: boolean) {
  const steps = [
    ...read("total.ts"),
    ...read("vat.ts"),
    ...call("Grep", { pattern: "formatMoney" }),
    ...edit("vat.ts"),
    ...edit("total.ts"),
    ...edit("email.tsx"),
    ...run("npm test -- cart", true),
    ...edit("RefundSummary.tsx"),
  ];
  const last: Part[] = running
    ? [
        ...steps,
        said(
          "Two tests failed because the refund screen still adds up its own rounded lines. I've moved it to the shared lines and I'm running the cart and refund tests again.",
        ),
        {
          type: "tool-call",
          id: "cart-running",
          name: "Bash",
          arguments: "",
          input: { command: "npm test -- cart refund", description: "Running the tests" },
          state: "input-complete",
        },
      ]
    : [
        ...steps,
        ...run("npm test -- cart refund"),
        ...run("npm test"),
        said(
          "The order total is now rounded once, and the receipt lines always add up to it.\n\nThe extra öre came from rounding VAT on every line and then adding up the rounded lines. I moved the rounding to the order, and share what's left over between the lines.\n\n### What changed\n\n- `total.ts` rounds the order's VAT once.\n- `vat.ts` has a new `splitVat` that shares it between the lines.\n- The receipt email and the refund screen read those lines.\n- Stripe amounts are untouched.",
        ),
      ];
  const messages: UIMessage[] = [
    asked("u1", "Why is the cart total one öre off on some orders?", now - 78 * MIN, 3),
    {
      id: "a1",
      role: "assistant",
      parts: [...read("total.ts"), said("VAT is rounded on every line and the rounded lines are then added up.")],
    },
    asked("u2", "Write a failing test for it before you fix anything.", now - 60 * MIN, 2),
    {
      id: "a2",
      role: "assistant",
      parts: [...edit("vat.test.ts"), said("The new test fails on order 10482 with 279.29 instead of 279.28.")],
    },
    asked(
      "u3",
      "Fix it properly now. Round once, on the order, not on every line. Keep the VAT per line on the receipt, because accounting reads it, but the lines have to add up to the total.\n\nCheck every place that shows money: cart, checkout, receipt email and refunds. Leave the Stripe amounts alone, they're right.",
      running ? now - 4 * MIN : now - 20 * MIN,
      running ? null : 14,
    ),
    { id: "a3", role: "assistant", parts: last },
  ];
  return hello(messages, running);
}

/** What the session says on connecting for the board of your side: your words, a failed command and a reply. */
export function yoursHello(...more: UIMessage[]) {
  const mine = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [said(text)] });
  return hello([
    mine("u1", "Fix it properly now. Round once, on the order, not on every line."),
    mine("u2", "! npm run lint"),
    printed("o2", "src/cart/vat.ts:12\n'round' is never used", 1),
    {
      id: "a2",
      role: "assistant",
      parts: call("mcp__moonvane__surface_open", {
        dsl: 'surface "receipt" title="Receipt, before and after" {}',
      }),
    },
    mine("u3", 'reply "receipt" {\n  note "After is right. Ship it."\n}'),
    ...more,
  ]);
}

/** What a `! <cmd>` printed. */
export const printed = (id: string, output: string, exitCode: number): UIMessage => ({
  id,
  role: "system",
  parts: [said(output)],
  metadata: { vcBash: { command: "npm run lint", output, exitCode, timedOut: false } },
});

function hello(messages: UIMessage[], busy = false) {
  return {
    type: "hello",
    context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
    auth: "subscription",
    threadId: "cart",
    messages,
    cards: [],
    openScreens: [],
    busy,
    handover: null,
    stopped: false,
  };
}
