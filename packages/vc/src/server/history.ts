import { repoRoot } from "./decisions/decision-record.js";
import { jsonRecords, loadRecords } from "./decisions/records.js";
import { screenCounts, type ShownScreen, shownScreens } from "./screens/screen-log.js";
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

/** How many decision records each Claude Code session wrote, by session id, in the repositories of `folders`. */
export async function decisionsBySession(folders: readonly string[]): Promise<Record<string, number>> {
  const roots = await Promise.all([...new Set(folders)].map((f) => repoRoot(f)));
  const counts: Record<string, number> = {};
  for (const root of new Set(roots)) {
    for (const { record } of jsonRecords(loadRecords(root))) {
      if (record.session) counts[record.session] = (counts[record.session] ?? 0) + 1;
    }
  }
  return counts;
}
