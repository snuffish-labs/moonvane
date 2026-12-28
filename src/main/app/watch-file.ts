// Following one file on disk, for the plan files and `keys.json`. No Electron import, so tests watch real files.

import { statSync, watch } from "node:fs";
import { basename, dirname } from "node:path";

/**
 * When to look at every file again after a watcher starts or stops. On macOS all watchers of the process share one
 * stream, which each start and stop opens again a little later on another thread, and a change made in between is never
 * told, whichever file it was in. Twice, since a busy machine can take longer than the first.
 */
const LOOK_AGAIN_MS = [300, 2000];

const watched = new Set<() => void>();
let looks: NodeJS.Timeout[] = [];

function lookAgainSoon(): void {
  for (const look of looks) clearTimeout(look);
  looks = watched.size === 0 ? [] : LOOK_AGAIN_MS.map((ms) => setTimeout(lookAgain, ms));
}

function lookAgain(): void {
  for (const look of [...watched]) look();
}

/** What tells one version of a file from the next; an editor that saves by renaming a new file over it changes `ino`. */
function versionOf(file: string): string | null {
  const stats = statSync(file, { throwIfNoEntry: false });
  return stats ? `${stats.ino} ${stats.mtimeMs} ${stats.size}` : null;
}

/**
 * Calls `changed` after each change to `file`, sometimes more than once for the same one. Watches its folder, not the file: an
 * editor that saves by renaming a new file over it would end a watch on the file. Throws when the folder can't be
 * watched. Returns how to stop.
 */
export function watchFile(file: string, changed: () => void, onError: (err: Error) => void): () => void {
  let version = versionOf(file);
  const look = (told: boolean) => {
    try {
      const now = versionOf(file);
      if (!told && now === version) return;
      version = now;
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    changed();
  };
  const watcher = watch(dirname(file), (_event, name) => {
    if (name === basename(file)) look(true);
  }).on("error", onError);
  const missed = () => look(false);
  watched.add(missed);
  lookAgainSoon();
  return () => {
    watched.delete(missed);
    watcher.close();
    lookAgainSoon();
  };
}
