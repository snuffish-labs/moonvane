import { folderName, shortPath } from "../window/sessions.js";

/** What `folder`, one of a coordinator's `folders`, is called: by its path when another has the same name. */
export const calledIn = (folder: string, folders: readonly string[]) =>
  folders.some((one) => one !== folder && folderName(one) === folderName(folder))
    ? shortPath(folder)
    : folderName(folder);
