import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { KeptIssues } from "../../src/issues/kept-issues.js";
import type { IssueDetails, IssueRow } from "../../src/protocol.js";

const row: IssueRow = {
  ...{ organization: "harbor/web", project: "web", repositoryId: "501", id: 187, type: "Bug", title: "Cards fail" },
  ...{ state: "Todo", category: "proposed", sprint: "web\\v2.4", changed: "2026-12-20T09:00:00Z", url: "https://x" },
};
const tove = { id: "tove", name: "Tove N." };
const text = { format: "markdown", text: "Paste them." } as const;
const issue = (id: number): IssueDetails => ({
  ...{ organization: "harbor/web", project: "web", id, type: "Bug", title: "Cards fail", state: "Todo" },
  ...{
    category: "proposed",
    assigned: tove,
    rev: 1,
    sprint: "web",
    createdBy: tove,
    description: text,
    criteria: null,
  },
  ...{ steps: null, severity: null, foundIn: null, remaining: null, related: { parent: null, children: [] } },
  gives: ["assigned"],
  comments: [{ id: 1, author: tove, text, created: "2026-12-20T09:00:00Z", edited: false }],
  ...{
    branches: [],
    pulls: [],
    morePulls: 0,
    attachments: [],
    failed: null,
    goes: [],
    people: [tove],
    url: "https://x",
  },
});
const file = () => join(mkdtempSync(join(tmpdir(), "issues-")), "issues.json");
const failed = (err: unknown) => {
  throw err;
};
async function next(at: string) {
  const kept = new KeptIssues(at, failed);
  await kept.load();
  return kept;
}

it("has your issues and those you opened at the next launch, readable by you only", async () => {
  const at = file();
  const kept = new KeptIssues(at, failed);
  kept.read("sam-l", "2026-12-21T09:00:00Z", [row]);
  kept.opened(issue(187));
  await vi.waitFor(async () => expect((await next(at)).known(row)?.item).toEqual(issue(187)));
  expect((await next(at)).issues()).toEqual({ at: "2026-12-21T09:00:00Z", issues: [row] });
  expect((await next(at)).known({ ...row, organization: "harbor/api" })).toBeNull();
  expect(statSync(at).mode & 0o777).toBe(0o600);
});

it("forgets what another account opened, and everything when you stop using GitHub", async () => {
  const at = file();
  const kept = new KeptIssues(at, failed);
  kept.read("sam-l", "2026-12-21T09:00:00Z", [row]);
  kept.opened(issue(187));
  kept.read("tove", "2026-12-21T10:00:00Z", []);
  expect(kept.known(row)).toBeNull();
  await vi.waitFor(() => expect(readFileSync(at, "utf8")).toContain("tove"));
  kept.forget();
  expect(kept.issues()).toBeNull();
  await vi.waitFor(() => expect(existsSync(at)).toBe(false));
});

it("uses no copy that lacks a part the window shows", async () => {
  const at = file();
  const { comments: _, ...older } = issue(187);
  const opened = [{ at: "2026-12-21T09:00:00Z", item: older }];
  writeFileSync(at, JSON.stringify({ login: "sam-l", at: "2026-12-21T09:00:00Z", issues: [row], opened }));
  expect((await next(at)).issues()).toBeNull();
});
