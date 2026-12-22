// What a table's columns hold, read from their values, so each gets the width and the look it needs.

import { toneOfWord } from "./Badge.js";
import { isPath } from "./Prose.js";

/** A path keeps its width, a number lines up at the right, a status is a badge, and text takes the rest. */
export type ColumnKind = "path" | "number" | "status" | "text";

const NUMBER = /^[+−-]?[$€£]?(?:\d{1,3}(?:[ ,]\d{3})+|\d+)(?:[.,]\d+)?\s?(?:%|ms|s|min|h|[kKMGT]?B|k|M|×|x)?$/;

/** A column is what at least four in five of its values are, so a dash or a note in one row doesn't change it. */
export function kindOfColumn(values: readonly string[]): ColumnKind {
  const filled = values.filter((v) => v !== "");
  const mostly = (is: (v: string) => boolean) => filled.length > 0 && filled.filter(is).length >= filled.length * 0.8;
  if (mostly((v) => NUMBER.test(v))) return "number";
  if (mostly((v) => toneOfWord(v) !== undefined)) return "status";
  return mostly(isPath) ? "path" : "text";
}

/** A path cut before its last name, which a folder ends in a slash. */
export function splitPath(path: string): { folder: string; name: string } {
  const cut = path.lastIndexOf("/", path.length - 2) + 1;
  return { folder: path.slice(0, cut), name: path.slice(cut) };
}

/** Whether two columns of paths say where each file was and where it goes: the same name in both, in every row. */
export const areMoves = (from: readonly string[], to: readonly string[]): boolean =>
  from.every((path, i) => path !== "" && splitPath(path).name === splitPath(to[i] ?? "").name);
