// Whether a session on your own server can start from a folder (plan SV6), by what the server last said.

import type { ServerState } from "../../main/server/server-sessions.js";
import { fullName, type Place } from "../../shared/place.js";
import { clockTime } from "../clock.js";

/**
 * `repository`: what it is called there, null until the folder is read. `refused` says why the folder can't go there, in
 * sentences.
 */
export type ServerStart = { name: string } & ({ repository: string | null } | { refused: string });

/** Undefined while you have no server. `repository` is undefined until the folder is read, and null outside git. */
export function serverStartOf(
  server: ServerState | undefined,
  repository: Place | null | undefined,
): ServerStart | undefined {
  if (!server) return undefined;
  const { name, reached, paused, lost, repositories } = server;
  const no = (refused: string) => ({ name, refused });
  if (lost)
    return no(`MoonVane hasn't reached it since ${clockTime(lost.since, Date.now())}. It tries again by itself.`);
  if (!reached) return no("MoonVane is reaching it.");
  if (paused) return no("It is paused, so nothing new starts there.");
  if (!repositories)
    return no("Its MoonVane is older than this one. Run moonvane --remote-control update there first.");
  if (repository === undefined) return { name, repository: null };
  if (!repository) return no("A session there works in a git repository, and this folder isn't in one.");
  const there = repositories.find(({ place }) => place === repository.id);
  return there
    ? { name, repository: there.name }
    : no(`It doesn't have ${fullName(repository)}. Clone it there first.`);
}
