// What a folder's row shows in the folder menu on home, and in the one beside the session menu.

import { folderName, shortPath } from "../window/sessions.js";

export const FolderIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-home-folder-icon">
    <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
  </svg>
);

/** The box of a folder a session may work in too. Its row says whether it is ticked, so this is only to look at and press. */
export const AlsoBox = ({ on }: { on: boolean }) => (
  <span className="kd-folder-box" data-on={on || undefined}>
    <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="3" />
      {on && <path d="M4.8 8.2l2.2 2.2 4.2-4.6" />}
    </svg>
  </span>
);

export const FolderWords = ({ path }: { path: string }) => (
  <>
    <span className="kd-home-folder-name">{folderName(path)}</span>
    <span className="kd-home-folder-path">{shortPath(path)}</span>
  </>
);

/** Where a session works, in a few words: the folder it starts in, and how many more. */
export const inFolders = (folder: string, others: readonly string[]) =>
  others.length > 0 ? `${folderName(folder)} + ${others.length}` : folderName(folder);
