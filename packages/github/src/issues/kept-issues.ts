// Your issues as last read, and those you opened last, in github/issues.json, so a launch without network still shows
// them. It holds their text, so only the user may read it, and it goes when you stop using GitHub (decision 0059). No
// Electron import, so tests use real files.

import { rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { IssueDetails, IssueKey, IssueRow, KnownIssue } from "../protocol.js";

/** How many opened issues the copy keeps, as for work items. */
const OPENED = 50;

/** `login`: whose issues they are, so nobody else is shown them once GitHub says who you are. */
type Copy = { login: string; at: string; issues: IssueRow[]; opened: KnownIssue[] };

type Check = (v: unknown) => boolean;
const text: Check = (v) => typeof v === "string";
const count: Check = (v) => typeof v === "number";
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const listOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
/** Every part the window reads has its check: a part added to the type without one doesn't compile. */
const parts =
  <T>(checks: { [K in keyof Required<T>]: Check }): Check =>
  (v) =>
    isObject(v) && Object.entries<Check>(checks).every(([key, check]) => check(v[key]));

const KEY = { organization: text, id: count, type: text, title: text, state: text };
const row = parts<IssueRow>({
  ...KEY,
  repositoryId: text,
  project: text,
  category: text,
  sprint: text,
  changed: text,
  url: text,
});
const person = parts<IssueDetails["createdBy"]>({ id: text, name: text, you: (v) => v === undefined || v === true });
const words = parts<NonNullable<IssueDetails["description"]>>({ format: (v) => v === "markdown", text });
const NEAR = { ...KEY, category: text, assigned: orNull(person) };
const none: Check = (v) => v === null;
const details = parts<IssueDetails>({
  ...NEAR,
  project: text,
  rev: count,
  sprint: text,
  createdBy: person,
  description: orNull(words),
  ...{ criteria: none, steps: none, severity: none, foundIn: none, remaining: none, failed: none },
  related: parts<IssueDetails["related"]>({
    parent: orNull(parts<NonNullable<IssueDetails["related"]["parent"]>>({ ...NEAR, criteria: none })),
    children: listOf(parts<IssueDetails["related"]["children"][number]>(NEAR)),
  }),
  comments: listOf(
    parts<IssueDetails["comments"][number]>({
      id: count,
      author: person,
      text: words,
      created: text,
      edited: (v) => typeof v === "boolean",
    }),
  ),
  branches: listOf(text),
  pulls: listOf(
    parts<IssueDetails["pulls"][number]>({
      id: count,
      repositoryId: text,
      repository: text,
      project: text,
      title: text,
      status: text,
      head: text,
      approvals: count,
      reviewers: count,
      url: text,
    }),
  ),
  morePulls: count,
  attachments: listOf(() => false),
  goes: listOf(
    parts<IssueDetails["goes"][number]>({
      name: text,
      category: text,
      removes: (v) => v === undefined || v === true,
      asks: (v) =>
        v === undefined ||
        listOf(
          parts<NonNullable<IssueDetails["goes"][number]["asks"]>[number]>({
            field: text,
            name: text,
            values: listOf(text),
          }),
        )(v),
    }),
  ),
  people: listOf(person),
  gives: listOf(text),
  readOnly: (v) => v === undefined || v === "changes" || v === "text",
  url: text,
});
const copy = parts<Copy>({
  login: text,
  at: text,
  issues: listOf(row),
  opened: listOf(parts<KnownIssue>({ at: text, item: details })),
});

const same = (a: IssueKey, b: IssueKey) => a.organization === b.organization && a.id === b.id;

export class KeptIssues {
  private copy: Copy | null = null;
  /** The last write or removal, which the next one waits for. */
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly failed: (err: unknown) => void,
  ) {}

  /** Reads what the last launch kept. One from before a part was added isn't used: the first read brings it all again. */
  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (copy(data)) this.copy = data as Copy;
  }

  /** What was read last, before GitHub has answered in this launch. */
  issues(): { at: string; issues: IssueRow[] } | null {
    return this.copy && { at: this.copy.at, issues: this.copy.issues };
  }

  login(): string | null {
    return this.copy?.login ?? null;
  }

  known(key: IssueKey): KnownIssue | null {
    return this.copy?.opened.find((o) => same(o.item, key)) ?? null;
  }

  /** Keeps a read, and gives your issues: those kept before when it brought none. Another account's are forgotten. */
  read(login: string, at: string, issues: IssueRow[] | null): IssueRow[] {
    const mine = this.copy?.login === login ? this.copy : null;
    if (issues === null && mine) return mine.issues;
    this.copy = { login, at, issues: issues ?? [], opened: mine?.opened ?? [] };
    this.write();
    return this.copy.issues;
  }

  /** Keeps an issue as it was read now, if a read has said who you are. */
  opened(item: IssueDetails): void {
    if (!this.copy) return;
    const others = this.copy.opened.filter((o) => !same(o.item, item));
    this.copy = { ...this.copy, opened: [...others, { at: new Date().toISOString(), item }].slice(-OPENED) };
    this.write();
  }

  forget(): void {
    this.copy = null;
    this.inTurn(() => rm(this.file, { force: true }));
  }

  private write(): void {
    const { copy } = this;
    this.inTurn(() => writeJsonAtomic(this.file, copy, 0o600));
  }

  private inTurn(run: () => Promise<void>): void {
    this.last = this.last.then(run).catch(this.failed);
  }
}
