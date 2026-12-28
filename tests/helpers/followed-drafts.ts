// The board PD-pushed's example: three drafts on a new file's lines, and the push that moved two and changed one.

import type { PullIteration } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { file, line } from "../../src/renderer/example/diff-lines.js";
import { placed } from "../../src/renderer/example/pull-review-data.js";
import { retryPull } from "../../src/renderer/example/retry-pull-data.js";
import type { PullDraft } from "../../src/renderer/pulls/drafts.js";

export const PATH = "src/billing/retry.ts";
const c = (text: string, old: number, now: number) => line("context", text, old, now);
const a = (text: string, now: number) => line("add", text, undefined, now);
const d = (text: string, old: number) => line("del", text, old);

const OPENS = "export async function retry(invoice: Invoice) {";
const ATTEMPT = "  const attempt = await nextAttempt(invoice)";
const LOG = "  log.info(`retrying ${" + "invoice.id}`)";
const PAID = ["  if (invoice.paid) {", "    log.info(`${" + "invoice.id} is paid`)", "    return null", "  }"];

/** The pull request's file as you read it, at the first push. */
export const before: FileDiff = placed(
  file(PATH, "modified", 7, 0, [
    ...[c(OPENS, 8, 8), a(ATTEMPT, 9), a(LOG, 10), c("  const card = await cardOf(invoice)", 9, 11)],
    ...[a("  const total = totalOf(invoice.lines)", 12), a("  const result = await charge(card, total)", 13)],
    ...[a("  if (result.declined) {", 14), a("    await sleep(30_000)", 15), a("    return retry(invoice)", 16)],
    ...[c("  }", 10, 17), c("  return result", 11, 18), c("}", 12, 19)],
  ]),
);
/** The same after the second. */
export const after: FileDiff = placed(
  file(PATH, "modified", 11, 0, [
    ...[c(OPENS, 8, 8), ...PAID.map((text, i) => a(text, 9 + i)), a(ATTEMPT, 13), a(LOG, 14)],
    ...[c("  const card = await cardOf(invoice)", 9, 15), a("  const total = totalOf(invoice.lines)", 16)],
    ...[a("  const result = await charge(card, total)", 17), a("  if (result.declined) {", 18)],
    ...[a("    await sleep(minutes(attempt))", 19), a("    return retry(invoice)", 20)],
    ...[c("  }", 10, 21), c("  return result", 11, 22), c("}", 12, 23)],
  ]),
);
/** What the second push changed. */
export const pushed: FileDiff = placed(
  file(PATH, "modified", 5, 1, [
    ...[c(OPENS, 8, 8), ...PAID.map((text, i) => a(text, 9 + i)), c(ATTEMPT, 9, 13), c(LOG, 10, 14)],
    ...[c("  const card = await cardOf(invoice)", 11, 15), c("  const total = totalOf(invoice.lines)", 12, 16)],
    ...[c("  const result = await charge(card, total)", 13, 17), c("  if (result.declined) {", 14, 18)],
    ...[d("    await sleep(30_000)", 15), a("    await sleep(minutes(attempt))", 19)],
    ...[c("    return retry(invoice)", 16, 20), c("  }", 17, 21), c("  return result", 18, 22), c("}", 19, 23)],
  ]),
);

const push = (id: number, head: string, message: string): PullIteration => ({
  ...{ id, author: "Anna L.", created: "2026-12-28T10:00:00Z", head, files: 1, paths: [PATH], reviewed: false },
  commits: [{ id: head, message }],
});
export const HEADS = ["a".repeat(40), "b".repeat(40), "c".repeat(40)] as const;
export const pushes = [push(1, HEADS[0], "Retry declined cards"), push(2, HEADS[1], "Skip invoices that are paid")];

export const pull = {
  ...{ ...retryPull, firstRead: null, stats: { files: 1, added: 11, removed: 0 } },
  ...{ author: { id: "anna", name: "Anna" }, head: HEADS[1] as string },
};

export const [LOGS, EMPTY, WAIT] = [
  "Log which attempt this is.",
  "Can the lines be empty here?",
  "This wait should be a setting.",
];
export const draft = (at: number, text: string, code: string, over: Partial<PullDraft> = {}): PullDraft => ({
  ...{ path: PATH, line: at, removed: false, text, before: [code], head: HEADS[0], me: pull.me },
  ...over,
});
export const drafts = [
  draft(10, LOGS, LOG),
  draft(12, EMPTY, "  const total = totalOf(invoice.lines)"),
  draft(15, WAIT, "    await sleep(30_000)"),
];
