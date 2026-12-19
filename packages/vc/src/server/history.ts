import { repoRoot } from "./decisions/decision-record.js";
import { jsonRecords, loadRecords, type RecordStatus } from "./decisions/records.js";
import { type ShownScreen, screenCounts, shownScreens } from "./screens/screen-log.js";
import { artifactRoots } from "./util/artifact-base.js";

// Klådler's History reads this from its main process (`visual-companion/history`); history.api.d.ts is its view.

/** How many screens each Claude Code session showed, by session id, across every project's artifact folder. */
export function screensBySession(env: NodeJS.ProcessEnv = process.env): Record<string, number> {
  return Object.fromEntries(screenCounts(artifactRoots(env)));
}

/** Every screen vc showed under a Claude Code session, newest first, across every project's artifact folder. */
export function pastScreens(env: NodeJS.ProcessEnv = process.env): ShownScreen[] {
  return shownScreens(artifactRoots(env));
}

/** A decision record a Claude Code session wrote: its number, topic, date (YYYY-MM-DD) and status. */
export type PastDecision = { session: string; id: string; topic: string; date: string; status: RecordStatus };

/**
 * Every decision record a Claude Code session wrote in the repositories of `folders`, newest first. Records with no
 * session (written outside one) are left out: History can only reopen a session.
 */
export async function pastDecisions(folders: readonly string[]): Promise<PastDecision[]> {
  const roots = await Promise.all([...new Set(folders)].map((f) => repoRoot(f)));
  const out: PastDecision[] = [];
  for (const root of new Set(roots)) {
    for (const { record } of jsonRecords(loadRecords(root))) {
      if (record.session)
        out.push({
          session: record.session,
          id: record.id,
          topic: record.topic,
          date: record.date,
          status: record.status,
        });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** How many decision records each Claude Code session wrote, by session id, in the repositories of `folders`. */
export async function decisionsBySession(folders: readonly string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const d of await pastDecisions(folders)) counts[d.session] = (counts[d.session] ?? 0) + 1;
  return counts;
}
