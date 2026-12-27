// The discussions of the DevOps mockups (docs/design/devops/mockups.html), as Azure DevOps would send them. All made up.

import type { Discussion, Discussions, ItemComment, Work, WorkItemPerson } from "@moonvane/azure-devops/protocol";

const HOUR = 3_600_000;
const now = Date.now();
const you: WorkItemPerson = { name: "Sam N.", you: true };
const anna: WorkItemPerson = { name: "Anna L." };
const jonas: WorkItemPerson = { name: "Jonas B." };
const mikael: WorkItemPerson = { name: "Mikael R." };
const sara: WorkItemPerson = { name: "Sara K." };
const elif: WorkItemPerson = { name: "Elif D." };

const thread = (
  id: number,
  waits: Discussion["waits"],
  title: string,
  said: [author: WorkItemPerson, text: string, hours: number][],
): Discussion => {
  const comments = said.map(
    ([author, text, hours], i): ItemComment => ({
      id: i + 1,
      author,
      text: { format: "markdown", text },
      created: new Date(now - hours * HOUR).toISOString(),
      edited: false,
    }),
  );
  const last = comments.at(-1) as ItemComment;
  return {
    ...{ organization: "shop", project: "Payments", id, type: "User Story", title, comments, waits },
    with: comments.findLast((c) => !c.author.you)?.author ?? you,
    comment: { id: last.id, author: last.author, text: last.text.text, created: last.created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: waits === "you" ? "new" : null,
  };
};

export const THREADS = [
  thread(9012, "you", "Retry declined card payments before the order is cancelled", [
    [jonas, "Can the number of tries be a setting? Support will ask for it.", 146],
    [you, "Yes, it is one now.", 144],
    [mikael, "Texts for the email are in the sheet, all three languages.", 98],
    [
      anna,
      "Should the email go out in the customer’s language or in the shop’s? Mikael has the texts in Swedish, Finnish and German.",
      2,
    ],
  ]),
  thread(9052, "you", "Refund webhook writes the first six digits of the card to the log", [
    [you, "The fix is in review.", 5],
    [sara, "Can I clean the logs before your fix is in, or do new lines come after me?", 3],
  ]),
  thread(9055, "you", "Alert on-call when the retry queue stands still", [
    [jonas, "Is 15 minutes right for the alert, or do we get woken for nothing at night?", 25],
  ]),
  thread(9040, "others", "Move the monthly payout report to the new ledger", [
    ...Array.from({ length: 33 }, (_, i): [WorkItemPerson, string, number] => [
      i % 2 ? anna : jonas,
      "The old report rounds each line, the ledger rounds the payout. We could keep the ledger’s way and show the difference on a line of its own.",
      200 - i,
    ]),
    [you, "Can two of these tasks move to Jonas so the report makes Friday?", 26],
  ]),
  thread(9031, "others", "Saved cards for returning customers", [
    [mikael, "Legal reads the privacy text now.", 120],
    [you, "Has legal answered about the privacy text?", 97],
  ]),
  thread(9047, "nobody", "Show VAT per line on the receipt email", [
    [mikael, "Agreed: round once per order, then share what is left over.", 49],
  ]),
  thread(8977, "nobody", "Refund part of an order from the admin", [
    [elif, "Shipped on Wednesday. Support has the guide.", 122],
  ]),
];

const read = {
  at: new Date(now).toISOString(),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
} as const;
export const work: Work = { state: "synced", items: [], ...read, failures: [] };
export const discussions = (items: Discussion[]): Discussions => ({ state: "synced", items, ...read, failures: [] });

export const SUMMARY =
  "Agreed: the new report uses the ledger’s dates, and finance keeps the old one for a year. Dropped: a PDF version. Still open: who tells the auditors, asked by Anna on 12 Jan and never answered.";
export const DRAFT = {
  after: 4,
  from: "orders.ts:18",
  text: "In the customer’s. The order keeps the language they checked out in, so the email uses that and falls back to the shop’s.",
};
