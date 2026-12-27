// A phone that is paired with MoonVane, and what its page shows: the PH boards' own example.

import type { PhoneCard, PhoneList, PhoneSession } from "../../shared/phone.js";

export const HOST = "studio-mac.example.ts.net";
const at = (year: number, month: number, day: number) => new Date(year, month, day, 12).getTime();
export const phone = { id: "p1", name: "Sam's iPhone", pairedAt: at(2026, 11, 24), seenAt: Date.now() + 60_000 };
export const works = { state: "works", host: HOST } as const;

const today = (hours: number, minutes: number) => new Date().setHours(hours, minutes, 0, 0);
export const ago = (minutes: number) => Date.now() - minutes * 60_000 - 5_000;
/** The boards' own example. */
export const board = (): Omit<PhoneList, "computer"> => ({
  waiting: [
    {
      id: "a",
      session: "a",
      name: "Refund table",
      line: "Approve Bash: git push origin refund-table",
      ring: "waiting",
      at: ago(4),
    },
    {
      id: "b",
      session: "b",
      name: "Search filters",
      line: "Which filters stay when you go back?",
      ring: "waiting",
      at: ago(9),
    },
    { id: "c", session: "c", name: "Invoice export", line: "Which layout for the PDF?", ring: "waiting", at: ago(12) },
  ],
  sessions: [
    { id: "1", session: "1", name: "Cart rounding", line: "Running npm test", ring: "working", at: ago(6) },
    { id: "2", session: "2", name: "Email receipts", line: "Done, tests ran", ring: "done", at: today(21, 58) },
    { id: "3", session: "3", name: "Checkout copy", line: "Idle", ring: "idle", at: today(20, 12) },
  ],
});

const wrote = (text: string) => ({ from: "you" as const, text });
const said = (text: string) => ({ from: "claude" as const, text });
const card: PhoneCard = {
  ...{ id: "a", name: "Refund table", folder: "shop-web", title: "Approve Bash?", at: ago(4) },
  ask: { kind: "approval", detail: "git push origin refund-table" },
};
const asking: PhoneSession = {
  ...{ id: "a", name: "Refund table", line: "Approve Bash", ring: "waiting", at: ago(4), running: true },
  latest: { words: [said("Tests pass. I want to push the branch so the pull request updates.")] },
  unread: [],
};
const options = [
  { label: "All of them", description: "The list looks as you left it" },
  { label: "Only the search words", description: "Less to clear by hand" },
  { label: "None", description: "As today" },
];
const question: PhoneCard = {
  ...{ ...card, id: "b", name: "Search filters", title: "Which filters stay when you go back?", at: ago(9) },
  ask: {
    kind: "question",
    questions: [{ question: "Which filters stay when you go back?", header: "Filters", multiSelect: false, options }],
  },
};
const filters: PhoneSession = {
  ...{ id: "b", name: "Search filters", line: "Which filters stay?", ring: "waiting", at: ago(9), running: true },
  latest: { words: [said("The filters are cleared when you go back to the list. I can keep them.")] },
  unread: [],
};
const layout: PhoneCard = {
  ...{ ...card, id: "c", name: "Invoice export", title: "Which layout for the PDF?", at: ago(12) },
  ask: {
    kind: "question",
    questions: [
      {
        ...{ question: "Which layout for the PDF?", header: "Layout", multiSelect: false },
        options: [
          { label: "One order on each page", description: "Easy to print and send" },
          { label: "All orders in one table", description: "Fewer pages" },
        ],
      },
    ],
  },
};
const invoices: PhoneSession = {
  ...{ id: "c", name: "Invoice export", line: "Which layout?", ring: "waiting", at: ago(12), running: true },
  latest: { words: [said("The export has every order now. The PDF can be laid out in two ways.")] },
  unread: [],
};
const receipts: PhoneSession = {
  ...{ id: "2", name: "Email receipts", line: "Done, tests ran", ring: "done", at: today(21, 58), running: true },
  latest: {
    words: [wrote("Send a receipt when an order is paid."), said("Receipts are sent now, and the tests pass.")],
  },
  unread: [],
};
const copy: PhoneSession = {
  ...{ id: "3", name: "Checkout copy", line: "Idle", ring: "idle", at: today(20, 12), running: true },
  latest: { words: [wrote("Make the checkout's texts shorter."), said("Every text is one sentence now.")] },
  unread: [],
};
const rounding: PhoneSession = {
  ...{ id: "1", name: "Cart rounding", line: "Running npm test", ring: "working", at: ago(6), running: true },
  latest: {
    words: [
      wrote("Round once, on the order, not on every line."),
      said("The total is rounded once now. I am running the tests to see that the receipt lines still add up."),
    ],
  },
  unread: [],
};
const OPEN = {
  a: { card, session: asking },
  b: { card: question, session: filters },
  c: { card: layout, session: invoices },
  "1": { card: null, session: rounding },
  "2": { card: null, session: receipts },
  "3": { card: null, session: copy },
};
type OpenId = keyof typeof OPEN;
export const isOpened = (id: string | null): id is OpenId => id !== null && id in OPEN;
const MINUTES: Partial<Record<OpenId, number>> = { a: 4, b: 9, c: 12, "1": 6 };
/** What a phone gets for a session, its minutes from now: the consts' own are from when this file loaded, which gets late. */
export const opened = (id: OpenId) => {
  const { card, session } = OPEN[id];
  const minutes = MINUTES[id];
  const at = minutes === undefined ? session.at : ago(minutes);
  return { card: card && { ...card, at }, session: { ...session, at } };
};
