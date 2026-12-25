// Files attached to a message. Claude gets each by its full path, in a list under the message's own words, and reads
// what it needs with its own tools: the file stays where it is, so a PDF or a long log goes as well as a text file,
// and reading one outside the session's folder asks you first, as any other read there does. Pure.

import { closed, openAfterEach } from "./fences.js";

/** Stands over the paths of the files a message carries, a `- ` line each. */
export const FILES = "Files I attached, by their full paths; read them as you need them:";

/** The most files one message carries, and the largest file: Claude reads at most 32 MB of a PDF. */
export const FILE_CAPS = { files: 10, bytes: 32 * 1024 * 1024 } as const;

const LISTED = /^- (.+)$/;

/** The last part of a path, as the chat names the file. */
export const fileName = (path: string): string => path.split(/[\\/]/).at(-1) || path;

/** The message Claude gets: your words, then the files' paths. `splitFiles` reads it back. */
export function withFiles(words: string, paths: readonly string[]): string {
  if (paths.length === 0) return words;
  const list = [FILES, ...paths.map((p) => `- ${p}`)].join("\n");
  return words.trim() ? `${closed(words)}\n\n${list}` : list;
}

/** A sent message's own words, and the paths of the files attached to them; what comes after the list stays words. */
export function splitFiles(message: string): { words: string; files: string[] } {
  const all = message.split("\n");
  const inFence = openAfterEach(all);
  const at = all.findIndex((line, i) => line === FILES && !inFence[i]);
  if (at < 0) return { words: message, files: [] };
  const files: string[] = [];
  let end = at + 1;
  for (let path = LISTED.exec(all[end] ?? ""); path?.[1]; path = LISTED.exec(all[++end] ?? "")) files.push(path[1]);
  const words = [all.slice(0, at), all.slice(end)].map((part) => part.join("\n").trim());
  return { words: words.filter(Boolean).join("\n\n"), files };
}

/** A file waiting in the message box; one that came back from a sent message has no size. */
export interface AttachedFile {
  path: string;
  size?: number;
}

/** "42 KB", "1.2 MB": a file's size as its chip says it. */
export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A file to attach. Reads its first byte, so a folder, or a file MoonVane may not open, is caught here and not by
 * Claude. Throws a message fit for the user.
 */
export async function fileToAttach(file: File, pathOf: (file: File) => string): Promise<AttachedFile> {
  const name = file.name || "That file";
  const path = pathOf(file);
  // A path on more than one line would end the list `splitFiles` reads.
  if (!path || path.includes("\n")) throw new Error(`${name} isn't a file on disk, so Claude can't read it.`);
  if (file.size > FILE_CAPS.bytes) throw new Error(`${name} is too large to attach. Files can be at most 32 MB.`);
  try {
    await file.slice(0, 1).arrayBuffer();
  } catch {
    throw new Error(`Couldn't read ${name}. Only files can be attached, not folders.`);
  }
  return { path, size: file.size };
}

/** `more` after `list`, each path once; or why that is more than a message carries. */
export function addFiles(
  list: readonly AttachedFile[],
  more: readonly AttachedFile[],
): { list: AttachedFile[] } | { problem: string } {
  const next = [...list];
  for (const file of more) if (!next.some((f) => f.path === file.path)) next.push(file);
  return next.length > FILE_CAPS.files ? { problem: `At most ${FILE_CAPS.files} files per message.` } : { list: next };
}
