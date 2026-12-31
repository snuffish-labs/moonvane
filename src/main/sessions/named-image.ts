// An image on this computer that Claude names in a session's chat. The page can't read the disk, and its Content Security
// Policy lets no file: address in, so main reads the file and hands it over as a data URL. No Electron import, so tests
// drive it directly.

import { readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { NamedImage } from "../../shared/ipc.js";
import { fileIn } from "../settings/editor.js";

/** The largest file the chat shows: a screenshot of a 6K screen is about half of it. */
const MOST_MEGABYTES = 20;

/** The kinds the chat shows, by their first bytes: a file's name can say anything. */
const KINDS: [type: string, starts: RegExp][] = [
  ["image/png", /^\x89PNG\r\n/],
  ["image/jpeg", /^\xff\xd8\xff/],
  ["image/gif", /^GIF8/],
  ["image/webp", /^RIFF.{4}WEBP/s],
];

/** What a path Claude names points at: anywhere for an absolute one (decision 0034), else in the session's `folder`. */
function fileOf(folder: string, path: string, home: string): string {
  if (path.startsWith("~/")) return join(home, path.slice(2));
  return isAbsolute(path) ? resolve(path) : fileIn(folder, path);
}

/** The image at `path`, as Claude in a session in `folder` names it. Rejects with why it can't be shown. */
export async function namedImage(folder: string, path: string, home: string): Promise<NamedImage> {
  const file = fileOf(folder, path, home);
  const found = await stat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") throw new Error(`${basename(file)} isn't there`);
    throw err;
  });
  if (!found.isFile()) throw new Error(`${basename(file)} isn't a file`);
  if (found.size > MOST_MEGABYTES * 1_000_000) throw new Error(`${basename(file)} is larger than ${MOST_MEGABYTES} MB`);
  const bytes = await readFile(file);
  const start = bytes.toString("latin1", 0, 12);
  const type = KINDS.find(([, starts]) => starts.test(start))?.[0];
  if (!type) throw new Error(`${basename(file)} isn't a PNG, JPEG, GIF or WebP`);
  return { file, src: `data:${type};base64,${bytes.toString("base64")}`, changedAt: found.mtimeMs };
}
