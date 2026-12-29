import type { UIMessage } from "@tanstack/ai";

// A turn of over fifty steps with several texts between them, for what a turn did in detail (issue 2338). Cart total
// rounding's next question: the same shop, moving every amount to the shared lines.

const MIN = 60_000;
type Part = UIMessage["parts"][number];
let calls = 0;
const said = (content: string): Part => ({ type: "text", content });
const thought = (content: string): Part => ({ type: "thinking", content });

function call(name: string, input: Record<string, unknown>, content = "", failed = false): Part[] {
  const id = `long-${++calls}`;
  return [
    { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content, state: failed ? "error" : "complete" },
  ];
}
const read = (...paths: string[]) =>
  paths.flatMap((path) => call("Read", { file_path: `src/${path}` }, `1\timport { orderVat } from "../cart/vat";`));
const grep = (pattern: string, content: string) => call("Grep", { pattern }, content);
const edit = (path: string, old_string: string, new_string: string) =>
  call("Edit", { file_path: `src/${path}`, old_string, new_string }, `The file src/${path} has been updated.`);
const run = (command: string, output = "", failed = false) => call("Bash", { command }, output, failed);

const REFUND_FAILS = `Exit code 1
 FAIL  src/refund/RefundSummary.test.tsx > adds up to what was charged
AssertionError: expected 279.92 to be 279.90

  Expected  279.90
  Received  279.92

 ❯ src/refund/RefundSummary.test.tsx:41:24

 Test Files  1 failed | 11 passed (12)
      Tests  2 failed | 59 passed (61)`;

const PARTS: Part[] = [
  said("I'll find every place that adds up money first."),
  ...grep(
    "formatMoney",
    "src/cart/CartTotal.tsx:18\nsrc/checkout/Summary.tsx:44\nsrc/mail/email.tsx:27\nsrc/refund/RefundSummary.tsx:31",
  ),
  ...grep("round\\(", "src/cart/vat.ts:12\nsrc/refund/RefundSummary.tsx:22\nsrc/report/monthly.ts:57"),
  ...read("cart/total.ts", "cart/vat.ts", "cart/CartTotal.tsx", "checkout/Summary.tsx", "mail/email.tsx"),
  ...read("refund/RefundSummary.tsx", "report/monthly.ts", "export/accounting.ts"),
  ...read(
    "money.ts",
    "cart/discount.ts",
    "cart/shipping.ts",
    "checkout/stripe.ts",
    "mail/lines.ts",
    "admin/OrderPage.tsx",
  ),
  thought("Three places round by themselves: the refund screen, the monthly report and the export."),
  said(
    "Three places still round by themselves: the refund screen, the monthly report and the export accounting reads. The cart, the checkout and the receipt email already use the shared lines, so I leave those alone.\n\nI start with the refund screen, since that is the one customers see.",
  ),
  ...read("refund/RefundSummary.test.tsx", "refund/refund.ts"),
  ...run("npm test -- refund", REFUND_FAILS, true),
  ...edit(
    "refund/RefundSummary.tsx",
    "  const vat = lines.map((l) => round(vatOf(l)));\n  const total = sum(lines.map(priceOf)) + sum(vat);",
    "  const { vat, lines: shared } = orderVat(lines);\n  const total = sum(shared.map(priceOf)) + vat;",
  ),
  ...edit("refund/refund.ts", 'import { round } from "../money";', 'import { orderVat } from "../cart/vat";'),
  ...edit("refund/refund.ts", "  return round(amount);", "  return orderVat(lines).vat;"),
  ...run("npm test -- refund", " Test Files  12 passed (12)\n      Tests  61 passed (61)"),
  said(
    "The refund screen reads the shared lines now, and its two failing tests pass. A refund of one line gives back exactly what that line was charged.\n\nThe monthly report is next. It rounds per day and not per order, so its sum can be off by more than one öre.",
  ),
  ...read("report/monthly.test.ts", "report/days.ts", "report/format.ts"),
  ...read("report/rates.ts", "report/bank.ts", "admin/totals.ts", "orders/order.ts"),
  ...grep("monthlyReport", "src/report/monthly.ts:9\nsrc/admin/ReportPage.tsx:20\nscripts/send-report.ts:14"),
  ...read("admin/ReportPage.tsx"),
  thought("A day's sum has to come from its orders' own VAT, which is already stored."),
  ...edit(
    "report/monthly.ts",
    "  const vat = round(sum(day.orders.flatMap((o) => o.lines).map(vatOf)));",
    "  const vat = sum(day.orders.map((o) => orderVat(o.lines).vat));",
  ),
  ...edit("report/days.ts", "export const byDay = (orders) =>", "export const byDay = (orders: Order[]) =>"),
  ...edit(
    "report/monthly.test.ts",
    "",
    'it("adds up to its orders", () => {\n  expect(report.vat).toBe(sum(orders.map(vat)));\n});',
  ),
  ...run("npm test -- report", " Test Files  4 passed (4)\n      Tests  23 passed (23)"),
  ...run("npm run typecheck", "> tsc --noEmit"),
  said(
    "The report now adds up what each order was charged. December comes to 48 112.40, the same as the bank says; before it was 48 112.57.\n\nLast is the export. Accounting reads that file by its columns, so I keep them as they are and change only where the amounts come from.",
  ),
  ...read("export/accounting.test.ts", "export/columns.ts", "export/csv.ts"),
  ...edit("export/accounting.ts", "    vat: round(vatOf(line)),", "    vat: shared[i].vat,"),
  ...edit(
    "export/accounting.ts",
    "  return lines.map((line) => ({",
    "  const { lines: shared } = orderVat(lines);\n  return lines.map((line, i) => ({",
  ),
  ...run("npm test -- export", " Test Files  3 passed (3)\n      Tests  17 passed (17)"),
  ...run("npm run export -- --month 2026-12 --dry-run", "1 204 orders, 3 118 lines\nVAT 48112.40"),
  ...call("Agent", { description: "Check that no place rounds by itself", subagent_type: "Explore" }, "None is left."),
  ...grep("round\\(", "src/cart/vat.ts:12"),
  ...run("npm test", " Test Files  88 passed (88)\n      Tests  214 passed (214)"),
  ...run("npm run lint", "Checked 312 files. No fixes needed."),
  ...run(
    "git diff --stat",
    " src/refund/RefundSummary.tsx | 4 ++--\n src/report/monthly.ts        | 2 +-\n 7 files changed, 14 insertions(+), 9 deletions(-)",
  ),
  said(
    "Every amount now comes from the shared lines.\n\nThe refund screen, the monthly report and the export no longer round by themselves. All 214 tests pass, and December's VAT is the same in all three: 48 112.40.",
  ),
];

/** What the session says on connecting, with the long turn done. */
export const longHello = (now: number) => ({
  type: "hello",
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "cart",
  messages: [
    {
      id: "u1",
      role: "user",
      parts: [said("Move the last places that round by themselves to the shared lines.")],
      metadata: { mvTurn: { startedAt: now - 40 * MIN, endedAt: now - 22 * MIN, end: "done" } },
    },
    { id: "a1", role: "assistant", parts: PARTS },
  ] satisfies UIMessage[],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
});
