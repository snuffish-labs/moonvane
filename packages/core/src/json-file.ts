// The profile's JSON files, read and replaced the same way; each caller checks the shape it reads.

import { chmod, readFile, rename, writeFile } from "node:fs/promises";

/** A JSON object, not an array or null. */
export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The file's JSON, unchecked, or undefined when the file isn't there yet. JSON that doesn't parse throws, naming the file. */
export async function readJsonFile(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return undefined;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Replaces the file with `data` in one rename, so a crash mid-write leaves the old file, not half a new one. With
 * `mode`, the file gets exactly that mode.
 */
export async function writeJsonAtomic(file: string, data: unknown, mode?: number): Promise<void> {
  // Named for MoonVane, since Claude Code's own settings folder is shared with other tools.
  const tmp = `${file}.moonvane.tmp`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, mode === undefined ? {} : { mode });
  // writeFile's mode passes through the umask and leaves a leftover file's mode as it was.
  if (mode !== undefined) await chmod(tmp, mode);
  await rename(tmp, file);
}
