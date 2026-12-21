// The walkthrough's file tree (plan RX7): files by chapter, then by folder, with the folders' common start cut so a
// name fits on one line.

/** The folder a path is in, with its slash; "" for a file at the root. */
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/**
 * Files by folder, the folders in the order their first file comes. Each folder's label drops the start every folder
 * shares, keeping at least its last part, so `src/Cli/Commands/` and `src/Core/Scanning/` read `Cli/Commands/` and
 * `Core/Scanning/`, and a lone `src/payments/` reads `payments/`. A file at the root has the label "".
 */
export function byFolder<F extends { path: string }>(files: F[]): { label: string; files: F[] }[] {
  const groups = new Map<string, F[]>();
  for (const f of files) groups.set(folderOf(f.path), [...(groups.get(folderOf(f.path)) ?? []), f]);
  const parts = [...groups.keys()].map((folder) => folder.split("/").slice(0, -1));
  // Never cut a whole folder: each keeps its last part, and the root's files keep nothing to cut.
  // With no files, Math.min() is Infinity: start from 0 so the loop ends.
  let cut = parts.length > 0 ? Math.min(...parts.map((p) => p.length - 1)) : 0;
  for (let i = 0; i < cut; i++) if (parts.some((p) => p[i] !== parts[0]?.[i])) cut = i;
  return [...groups].map(([folder, list]) => ({
    label: folder.split("/").slice(Math.max(cut, 0)).join("/"),
    files: list,
  }));
}
