import { screenCounts } from "./screens/screen-log.js";
import { artifactRoots } from "./util/artifact-base.js";

// Klådler's History reads this from its main process (`visual-companion/history`); history.api.d.ts is its view.

/** How many screens each Claude Code session showed, by session id, across every project's artifact folder. */
export function screensBySession(env: NodeJS.ProcessEnv = process.env): Record<string, number> {
  return Object.fromEntries(screenCounts(artifactRoots(env)));
}
