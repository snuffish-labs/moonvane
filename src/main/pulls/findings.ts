// What review skills found in the pull requests you review (plan RV2), handed in by ordinary sessions and kept in
// pull-findings.json in the profile until the pull request leaves the list. No Electron import.

import { rename } from "node:fs/promises";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type FindingsCall, findingOf } from "@moonvane/core/protocol";
import { hostOfKey, numberOfKey, viewedKey } from "@moonvane/pulls";
import type { ReviewReport, ReviewReports } from "../../shared/findings.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { gitHubName } from "../sessions/repository.js";

/** The pull requests each host lists now; null for a host that hasn't been read. */
export type ListedPulls = { azure: readonly InboxPull[] | null; github: readonly InboxPull[] | null };

interface FindingsDeps {
  file: string;
  /** The address the session's repository is fetched from; empty when it has none. */
  originOf: (session: string) => Promise<string>;
  listed: () => ListedPulls;
  onChange: (reports: ReviewReports) => void;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function reportOf(v: unknown): ReviewReport | null {
  if (!isObject(v) || typeof v.by !== "string" || typeof v.commit !== "string" || typeof v.at !== "string") return null;
  if (!Array.isArray(v.findings)) return null;
  const findings = v.findings.map(findingOf).filter((f) => f !== null);
  return findings.length === v.findings.length ? { by: v.by, commit: v.commit, at: v.at, findings } : null;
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

  constructor(private readonly deps: FindingsDeps) {}

  /** The reports on every pull request; rejects when the file can't be read, which leaves a broken one set aside. */
  async all(): Promise<ReviewReports> {
    await this.#load();
    return this.#reports;
  }

  /** Keeps what a session's review found, and answers what Claude is told. */
  async handIn(session: string, call: FindingsCall): Promise<{ text: string } | { error: string }> {
    try {
      const pull = await this.#pullOf(session, call.pull);
      await this.#load();
      const key = viewedKey(pull);
      const { by, commit, findings } = call;
      const others = (this.#reports[key] ?? []).filter((r) => r.by !== by);
      const report = { by, commit, at: new Date().toISOString(), findings };
      this.#reports = { ...this.#open(), [key]: [report, ...others] };
      this.deps.onChange(this.#reports);
      await this.#write();
      return { text: said(pull, call) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The pull request with that number in the session's repository, as MoonVane lists it. */
  async #pullOf(session: string, id: number): Promise<InboxPull> {
    const origin = await this.deps.originOf(session);
    const { azure, github } = this.deps.listed();
    const devOps = azureRepoOf(origin);
    const name = gitHubName(origin);
    const pulls = devOps ? azure : name ? github : null;
    const isIts = (p: InboxPull) =>
      devOps
        ? same(p.organization, devOps.organization) &&
          same(p.project, devOps.project) &&
          same(p.repository, devOps.repository)
        : same(`${p.organization}/${p.repository}`, name ?? "");
    const pull = pulls?.find((p) => p.id === id && isIts(p));
    if (pull) return pull;
    const why =
      devOps || name
        ? `it lists no pull request ${id} in this repository`
        : "the working folder's origin is a repository neither on GitHub nor in Azure DevOps";
    throw new Error(`MoonVane can't show these: ${why}. Give the user your findings in the chat.`);
  }

  /** The reports without those of pull requests that left the list of a host that was read. */
  #open(): ReviewReports {
    const { azure, github } = this.deps.listed();
    const open = new Set([...(azure ?? []), ...(github ?? [])].map(viewedKey));
    const read = (key: string) =>
      (hostOfKey({ repositoryId: key.split("/")[1] ?? "" }) === "github" ? github : azure) !== null;
    return Object.fromEntries(Object.entries(this.#reports).filter(([key]) => open.has(key) || !read(key)));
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
