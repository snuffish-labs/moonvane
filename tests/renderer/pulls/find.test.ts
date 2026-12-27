import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { expect, it } from "vitest";
import { markedRuns } from "../../../src/renderer/find/marked-runs.js";
import { findLead, foundIn, wordsOf } from "../../../src/renderer/pulls/find.js";
import type { NextPull } from "../../../src/renderer/pulls/next.js";

const entry = (id: number, over: Partial<InboxPull> = {}, on: NextPull["on"] = null): NextPull => ({
  pull: {
    organization: "contoso",
    id,
    title: "Ledger: export payouts as CSV",
    author: { id: "anna", name: "Lind, Anna" },
    repository: "shop-api",
    source: `feature/${id}`,
    target: "main",
    about: { description: "Mentions Refunds", workItems: [{ id: 9012, title: "Month-end report" }], titlesError: null },
    group: "waiting",
    ...over,
  } as InboxPull,
  group: "review",
  reason: null,
  on,
});
const ids = (query: string, ...entries: NextPull[]) => foundIn(entries, wordsOf(query)).map((e) => e.pull.id);

it("looks in the title, number, person, repository, branches and tasks, and in nothing else", () => {
  const one = entry(1471, { source: "fix/cart-lock", target: "release/9" });
  for (const query of ["PAYOUTS", "!1471", "471", "anna", "shop-api", "cart-lock", "release/9", "#9012", "month-end"])
    expect(ids(query, one), query).toEqual([1471]);
  expect(ids("refunds", one)).toEqual([]);
  expect(ids("payouts", entry(2, { about: { error: "503" } }))).toEqual([2]);
});

it("wants every word, wherever each stands, and keeps the list's order", () => {
  const all = [entry(3), entry(1, { title: "Cart" }), entry(2)];
  expect(ids("  anna csv ", ...all)).toEqual([3, 2]);
});

it("says how many match and whose they are", () => {
  const base = entry(1);
  const jonas = { author: { id: "jonas", name: "Jonas B" } };
  const said = (...found: NextPull[]) => findLead(found, 22, " ledger ");
  expect(said(base, entry(2, {}, base.pull))).toEqual({
    lead: "2 of 22 match “ledger”",
    sub: "Both are Anna's. The second builds on the first.",
  });
  expect(said(base)).toEqual({ lead: "1 of 22 matches “ledger”", sub: "It is Anna's." });
  expect(said(base, entry(2), entry(3)).sub).toBe("All 3 are Anna's.");
  expect(said(entry(1, { group: "yours" }), entry(2, { group: "yours" })).sub).toBe("Both are yours.");
  expect(said(base, entry(2, {}, entry(9).pull)).sub).toBe("Both are Anna's.");
  expect(said(base, entry(2, jonas)).sub).toBe("They are from 2 people.");
});

it("marks every place a word stands in", () => {
  const marked = (text: string, query: string) =>
    markedRuns(text, wordsOf(query))
      .map((r) => (r.on ? `[${r.text}]` : r.text))
      .join("");
  expect(marked("Ledger: read the ledger", "ledger")).toBe("[Ledger]: read the [ledger]");
  expect(marked("Export", "exp port")).toBe("[Export]");
  // İ is two letters in lower case, so a mark would stand in the wrong place.
  expect(marked("İstanbul rates", "rates")).toBe("İstanbul rates");
});
