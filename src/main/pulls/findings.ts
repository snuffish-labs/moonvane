// What review skills found in the pull requests you review (plan RV2), handed in by ordinary sessions and kept in
// pull-findings.json in the profile until the pull request leaves the list. No Electron import.

import { createHash } from "node:crypto";
import { rename } from "node:fs/promises";
import type { InboxPull, SuggestedComment } from "@moonvane/azure-devops/protocol";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type Finding, type FindingsCall, findingOf } from "@moonvane/core/protocol";
import { hostOfKey, numberOfKey, viewedKey } from "@moonvane/pulls";
import type { FoundTwice, ReviewReport, ReviewReports } from "../../shared/findings.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { gitHubName, remotesOf, repositoryOf } from "../sessions/repository.js";
import type { SkillRun } from "../sessions/sessions.js";
import { isRepositoryOf } from "./review-skills.js";

/** What a host lists now, and whether one with `key` that isn't there may be open all the same, as when a read failed. */
type Listed = { pulls: readonly InboxPull[]; mayMiss: (key: string) => boolean };

/** The pull requests of each host; null for one whose list hasn't been read. */
export type ListedPulls = { azure: Listed | null; github: Listed | null };

interface FindingsDeps {
  file: string;
  /** The session's working folder; null when MoonVane no longer has it. */
  folderOf: (session: string) => string | null;
  /** The review skill you started it with; null for one you had review in the chat. */
  skillOf: (session: string) => SkillRun | null;
  /** Whether a session in `folder` has a skill named so. */
  hasSkill: (folder: string, name: string) => boolean;
  listed: () => ListedPulls;
  onChange: (reports: ReviewReports) => void;
  /** Has Claude say which findings are the same problem as one of its first read's comments. */
  foundTwice: (findings: readonly Finding[], comments: readonly SuggestedComment[]) => Promise<FoundTwice[]>;
  log: { error: (what: string, err: unknown) => void };
}

type Twice = NonNullable<ReviewReport["twice"]>;

function reportOf(v: unknown): ReviewReport | null {
  if (!isObject(v) || typeof v.by !== "string" || typeof v.commit !== "string" || typeof v.at !== "string") return null;
  if (!Array.isArray(v.findings)) return null;
  const findings = v.findings.map(findingOf).filter((f) => f !== null);
  if (findings.length !== v.findings.length) return null;
  const { by, commit, at } = v;
  if (v.twice === undefined) return { by, commit, at, findings };
  const twice = twiceOf(v.twice);
  return twice ? { by, commit, at, findings, twice } : null;
}

function twiceOf(v: unknown): Twice | null {
  if (!isObject(v) || typeof v.of !== "string" || !Array.isArray(v.same)) return null;
  const same = v.same.map(sameOf).filter((p) => p !== null);
  return same.length === v.same.length ? { of: v.of, same } : null;
}

function sameOf(v: unknown): FoundTwice | null {
  if (!isObject(v) || typeof v.finding !== "number" || !isObject(v.comment)) return null;
  const { path, line, text } = v.comment;
  if (typeof path !== "string" || typeof line !== "number" || typeof text !== "string") return null;
  return { finding: v.finding, comment: { path, line, text } };
}

/** A report to hold against the first read's comments; `id` is this one of the two, tried once. */
type ToCompare = { key: string; report: ReviewReport; comments: SuggestedComment[]; of: string; id: string };

/** A first read's comments in short: another one tells that it has read more since. */
const shortOf = (comments: readonly SuggestedComment[]) =>
  createHash("sha256").update(JSON.stringify(comments)).digest("hex").slice(0, 16);

/** What Claude's first read says of the commit a report is of, once it is whole; none for one that has nothing to say. */
function readOf(pull: InboxPull | undefined, report: ReviewReport): SuggestedComment[] {
  const read = pull?.head === report.commit ? pull.firstRead : null;
  return read?.state === "read" && !read.rest ? read.read.comments : [];
}

function reportsOf(file: string, data: unknown): ReviewReports {
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  return Object.fromEntries(
    Object.entries(data).map(([key, kept]) => {
      const reports = Array.isArray(kept) ? kept.map(reportOf).filter((r) => r !== null) : [];
      if (!Array.isArray(kept) || reports.length !== kept.length)
        throw new Error(`${file}: ${key} has a report that isn't whole`);
      return [key, reports];
    }),
  );
}

export class PullFindings {
  #reports: ReviewReports = {};
  /** What the file holds is read once, before the first report is shown or kept. */
  #loaded: Promise<void> | null = null;
  #written: Promise<void> = Promise.resolve();
  #isComparing = false;
  /** Those Claude couldn't compare, which aren't tried again until MoonVane restarts, as a first read isn't. */
  readonly #failed = new Set<string>();

  constructor(private readonly deps: FindingsDeps) {}

  /** The reports on every pull request; rejects when the file can't be read, which leaves a broken one set aside. */
  async all(): Promise<ReviewReports> {
    await this.#load();
    return this.#reports;
  }

  /** Keeps what a session's review found, and answers what Claude is told. */
  async handIn(session: string, call: FindingsCall): Promise<{ text: string } | { error: string }> {
    try {
      const pull = this.#pullOf(session, call);
      await this.#load();
      const key = viewedKey(pull);
      const { commit, findings } = call;
      const by = this.#byOf(session, pull, call.by);
      const others = (this.#reports[key] ?? []).filter((r) => r.by !== by);
      const report = { by, commit, at: new Date().toISOString(), findings };
      this.#reports = { ...this.#open(), [key]: [report, ...others] };
      this.deps.onChange(this.#reports);
      await this.#write();
      void this.compare();
      return { text: said(pull, call) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Has Claude hold each report against its own first read of the same push, once both are there (plan RV10); one that
   * can't be compared leaves every card as it was. Called after a report and after each read of the lists. Not before the
   * window asked for the reports: that read is the one that says so when the file is broken.
   */
  async compare(): Promise<void> {
    if (this.#isComparing || this.#loaded === null) return;
    this.#isComparing = true;
    try {
      await this.#load();
      for (let next = this.#toCompare(); next; next = this.#toCompare()) await this.#compareOne(next);
    } catch (err) {
      this.deps.log.error("comparing what a review skill and the first read found", err);
    } finally {
      this.#isComparing = false;
    }
  }

  #toCompare(): ToCompare | null {
    const { azure, github } = this.deps.listed();
    const pulls = new Map([...(azure?.pulls ?? []), ...(github?.pulls ?? [])].map((p) => [viewedKey(p), p]));
    for (const [key, reports] of Object.entries(this.#reports)) {
      for (const report of reports) {
        const comments = readOf(pulls.get(key), report);
        const of = shortOf(comments);
        const due = report.findings.length > 0 && comments.length > 0 && report.twice?.of !== of;
        const id = `${key} ${report.by} ${report.at} ${of}`;
        if (due && !this.#failed.has(id)) return { key, report, comments, of, id };
      }
    }
    return null;
  }

  async #compareOne({ key, report, comments, of, id }: ToCompare): Promise<void> {
    try {
      const same = await this.deps.foundTwice(report.findings, comments);
      // The skill may have handed in another report meanwhile, which takes its place.
      const now = this.#reports[key];
      if (!now) return;
      const compared = { ...report, twice: { of, same } };
      this.#reports = { ...this.#reports, [key]: now.map((r) => (r === report ? compared : r)) };
      this.deps.onChange(this.#reports);
      await this.#write();
    } catch (err) {
      this.#failed.add(id);
      this.deps.log.error(`comparing what ${report.by} and the first read found`, err);
    }
  }

  /**
   * Whose report it is. The skill the session was started with, whatever Claude calls it, so the Reviews panel finds it;
   * but you can have the same session run another skill, or review another pull request.
   */
  #byOf(session: string, pull: InboxPull, by: string): string {
    const run = this.deps.skillOf(session);
    const folder = this.deps.folderOf(session);
    if (!run?.pull || viewedKey(run.pull) !== viewedKey(pull)) return by;
    return folder !== null && this.deps.hasSkill(folder, by) ? by : run.name;
  }

  /**
   * The pull request with that number in one of the repositories the session's folder has as a remote, as MoonVane
   * lists it. In a fork's clone two can have it; the one at the commit the review read is meant.
   */
  #pullOf(session: string, { pull: id, commit }: FindingsCall): InboxPull {
    const folder = this.deps.folderOf(session);
    const { azure, github } = this.deps.listed();
    // One without a host is neither on GitHub nor in Azure DevOps.
    const hosts = (folder === null ? [] : remotesOf(repositoryOf(folder))).flatMap((address) =>
      azureRepoOf(address) ? { address, list: azure } : gitHubName(address) ? { address, list: github } : [],
    );
    const pulls = hosts.flatMap(
      ({ address, list }) => list?.pulls.filter((p) => p.id === id && isRepositoryOf(address, p)) ?? [],
    );
    const pull = pulls.find((p) => p.head === commit) ?? pulls[0];
    if (pull) return pull;
    if (hosts.some(({ list }) => list === null))
      throw new Error("MoonVane hasn't read the list of pull requests yet. Hand your findings in again in a minute.");
    const why =
      hosts.length > 0
        ? `it lists no pull request ${id} in this repository`
        : "the working folder's repository is neither on GitHub nor in Azure DevOps";
    throw new Error(`MoonVane can't show these: ${why}. Give the user your findings in the chat.`);
  }

  /** The reports without those of pull requests that left their host's list. */
  #open(): ReviewReports {
    const { azure, github } = this.deps.listed();
    const open = new Set([...(azure?.pulls ?? []), ...(github?.pulls ?? [])].map(viewedKey));
    const mayBeOpen = (key: string) => {
      const listed = hostOfKey({ repositoryId: key.split("/")[1] ?? "" }) === "github" ? github : azure;
      return open.has(key) || !listed || listed.mayMiss(key);
    };
    return Object.fromEntries(Object.entries(this.#reports).filter(([key]) => mayBeOpen(key)));
  }

  #load(): Promise<void> {
    this.#loaded ??= this.#read().catch((err) => {
      this.#loaded = null;
      throw err;
    });
    return this.#loaded;
  }

  async #read(): Promise<void> {
    const { file } = this.deps;
    const data = await readJsonFile(file).catch((err) => setAside(file, err));
    if (data === undefined) return;
    try {
      this.#reports = reportsOf(file, data);
    } catch (err) {
      await setAside(file, err);
    }
  }

  /** One write at a time, each with every report handed in by then. */
  #write(): Promise<void> {
    const write = this.#written.then(() => writeJsonAtomic(this.deps.file, this.#reports));
    this.#written = write.catch(() => undefined);
    return write;
  }
}

/** Moves a broken file out of the way, so the next report can be kept, and throws with why. */
async function setAside(file: string, err: unknown): Promise<never> {
  // The disk's own error: the file itself may be fine.
  if (err instanceof Error && "code" in err) throw err;
  const aside = `${file}.corrupt`;
  await rename(file, aside);
  throw new Error(`${err instanceof Error ? err.message : String(err)}. It is set aside as ${aside}`);
}

function said(pull: InboxPull, { commit, findings }: FindingsCall): string {
  const what = `${findings.length} ${findings.length === 1 ? "finding shows" : "findings show"} in the review of ${numberOfKey(pull)}`;
  const old =
    pull.head && pull.head !== commit
      ? ` The pull request is at ${pull.head} now, so they stand above the files as found before the latest push.`
      : "";
  return `${what}, as drafts only the user sees. Nothing was posted.${old}`;
}
