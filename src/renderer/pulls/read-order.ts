import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { hasSoFar } from "./by-claude.js";

/**
 * The files in Claude's suggested order (plan M3 F3) once its first read of this push is in, or has split it into
 * chapters; files it left out keep
 * their place after the ones it ordered. Without a read, the files stay as Azure DevOps sent them.
 */
export function inReadOrder(files: FileDiff[], firstRead: InboxPull["firstRead"]): FileDiff[] {
  const read = hasSoFar(firstRead);
  if (!read) return files;
  const rank = new Map(read.order.map((o, i) => [o.path, i]));
  const at = (f: FileDiff) => rank.get(f.path) ?? rank.size;
  return files
    .map((f, i) => ({ f, i }))
    .sort((a, b) => at(a.f) - at(b.f) || a.i - b.i)
    .map(({ f }) => f);
}
