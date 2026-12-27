// The V-PR example's files with code to read in each change, for the zen mode boards.

import type { FileDiff } from "@moonvane/core";

type Hunk = FileDiff["hunks"][number];
const L = (kind: Hunk["lines"][number]["kind"], text: string, old = 0, now = 0): Hunk["lines"][number] => ({
  ...{ kind, text },
  ...(old > 0 && { old }),
  ...(now > 0 && { new: now }),
});
const adds = (from: number, text: string) => text.split("\n").map((t, i) => L("add", t, 0, from + i));
const hunk = (lines: Hunk["lines"]): Hunk => ({
  ...{ oldStart: lines.find((l) => l.old)?.old ?? 0, oldLines: lines.filter((l) => l.old).length },
  ...{ newStart: lines.find((l) => l.new)?.new ?? 0, newLines: lines.filter((l) => l.new).length },
  ...{ section: "", lines },
});
const F = (path: string, status: FileDiff["status"], hunks: Hunk[]): FileDiff => ({
  ...{ path, status, binary: false, blob: `b-${path}`, hunks },
  added: hunks.flatMap((h) => h.lines).filter((l) => l.kind === "add").length,
  removed: hunks.flatMap((h) => h.lines).filter((l) => l.kind === "del").length,
});

export const zenFiles: FileDiff[] = [
  F("src/payments/PaymentRetryWorker.ts", "modified", [
    hunk([
      L("context", "export async function chargeOrder(order: Order) {", 34, 34),
      L("context", "  const psp = pspFor(order)", 35, 35),
      L("context", "  await orders.lock(order.id)", 36, 36),
      L("context", "", 37, 37),
      L("context", "  const charge = await psp.charge(order)", 38, 38),
      L("context", "  if (charge.ok) return markPaid(order)", 39, 39),
      ...adds(
        40,
        `  if (isRetryable(charge.code)) {
    await queue.add("retry", { orderId: order.id })
    return markPending(order)
  }`,
      ),
      L("del", "  await orders.unlock(order.id)", 40),
      L("context", "  return markFailed(order, charge.code)", 41, 44),
      L("context", "}", 42, 45),
    ]),
    hunk([
      L("context", "", 48, 51),
      ...adds(
        52,
        `queue.on("retry", async ({ orderId, tries = 0 }) => {
  const order = await orders.find(orderId)
  if (!order || order.status === "cancelled") return

  const charge = await pspFor(order).charge(order)
  if (charge.ok) return markPaid(order)
  log.info("retry declined", { orderId, bin: order.card.bin })
  if (tries >= MAX_TRIES) return markFailed(order, charge.code)
  await queue.add("retry", { orderId, tries: tries + 1 }, { delay: WAITS[tries] })
})`,
      ),
    ]),
  ]),
  F("src/payments/retryPolicy.ts", "added", [
    hunk(
      adds(
        1,
        `import { minutes } from "../time"

/** How long to wait before each new try. */
export const WAITS = [minutes(1), minutes(10), minutes(60)]
export const MAX_TRIES = WAITS.length

export const isRetryable = (code: string) => RETRYABLE.has(code)

/** The bank may answer these differently in a while. */
const RETRYABLE = new Set([
  "51",
  "91",
  "05",
])`,
      ),
    ),
  ]),
  F("src/webhooks/stripe.ts", "modified", [
    hunk([
      L("context", "export async function onDeclined(event: DeclinedEvent) {", 18, 18),
      L("context", "  const order = await orders.find(event.orderId)", 19, 19),
      L("context", "  if (!order) return", 20, 20),
      L("del", "  await psp.charge(order)", 21),
      L("del", "  await markPaid(order)", 22),
      ...adds(
        21,
        `  await queue.add("retry", { orderId: order.id })
  await markPending(order)
  await audit.log("retry.queued", order.id)`,
      ),
      L("context", "}", 23, 24),
    ]),
  ]),
  F("tests/payments/retry.test.ts", "added", [
    hunk(
      adds(
        1,
        `it("pays on the second try", async () => {
  psp.declinesOnce("51")
  await chargeOrder(order)
  await clock.forward(minutes(1))
  expect(order.status).toBe("paid")
})`,
      ),
    ),
  ]),
  F("docs/payments.md", "modified", [
    hunk([
      L("context", "## Declined cards", 12, 12),
      L("del", "A declined card fails the order.", 13),
      L("add", "A card declined for a temporary reason is tried three more times,", 0, 13),
      L("add", "after 1, 10 and 60 minutes. The order is pending until then.", 0, 14),
    ]),
  ]),
];
