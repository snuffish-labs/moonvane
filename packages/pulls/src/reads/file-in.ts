// Which file of a checkout Claude means, when it is one. No Electron import.

import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

/** `path` as it is in the folder, or null when no file there has it: one outside it doesn't count. */
export async function fileIn(cwd: string, path: string): Promise<string | null> {
  try {
    const [root, file] = await Promise.all([realpath(cwd), realpath(resolve(cwd, path))]);
    const inside = relative(root, file);
    if (inside.startsWith("..") || isAbsolute(inside) || !(await stat(file)).isFile()) return null;
    return inside.split(sep).join("/");
  } catch {
    // No such file: that is the answer.
    return null;
  }
}
