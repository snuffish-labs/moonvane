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

/** A folder of the folder view: `name` is what its row says, `path` the whole folder with its slash. */
export type Folder<F> = { path: string; name: string; folders: Folder<F>[]; files: F[] };

const byName = (a: string, b: string) => a.localeCompare(b, "en");

/**
 * Files as a file explorer shows them: in each folder its folders, then its files, both by name. A folder that holds
 * nothing but one folder shares its row, so `src/payments` is one step and not two.
 */
export function folderTree<F extends { path: string }>(files: F[], path = "", name = ""): Folder<F> {
  const here: F[] = [];
  const under = new Map<string, F[]>();
  for (const f of files) {
    const rest = f.path.slice(path.length);
    const slash = rest.indexOf("/");
    if (slash < 0) here.push(f);
    else under.set(rest.slice(0, slash), [...(under.get(rest.slice(0, slash)) ?? []), f]);
  }
  const folders = [...under]
    .sort(([a], [b]) => byName(a, b))
    .map(([child, inside]) => {
      const folder = folderTree(inside, `${path}${child}/`, child);
      const [only, ...others] = folder.folders;
      const passes = only && others.length === 0 && folder.files.length === 0;
      return passes ? { ...only, name: `${child}/${only.name}` } : folder;
    });
  return { path, name, folders, files: here.sort((a, b) => byName(a.path, b.path)) };
}

/** The files from the top of the folder view to its foot. */
export const inFolderOrder = <F extends { path: string }>(files: F[]): F[] => {
  const down = (folder: Folder<F>): F[] => [...folder.folders.flatMap(down), ...folder.files];
  return down(folderTree(files));
};
