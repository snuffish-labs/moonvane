// What changed in a session's folder on your own server (plan SV9): asked of the server, which reads it there the way
// `Reviews` does here (decision NNNN).

import { isObject } from "@moonvane/core/json-file";
import type { SessionDiff } from "../../shared/ipc.js";
import type { ChangedFile, Reviews } from "../sessions/review.js";

export type ReviewsThere = Pick<
  Reviews,
  "diff" | "changed" | "newer" | "reviewed" | "blobs" | "lines" | "image" | "revert" | "edit"
>;

const isText = (v: unknown): v is string => typeof v === "string";
const isCount = (v: unknown): v is number => typeof v === "number";

const isDiff = (v: unknown): v is SessionDiff =>
  isObject(v) && isText(v.path) && isCount(v.added) && isCount(v.removed) && Array.isArray(v.hunks);

const isChanged = (v: unknown): v is ChangedFile => isObject(v) && isText(v.file) && isText(v.path);

const listOf =
  <T>(is: (v: unknown) => v is T) =>
  (v: unknown): v is T[] =>
    Array.isArray(v) && v.every(is);

/** `asks` has the server do `call` for session `id`. */
export function reviewsThere(asks: (id: string, call: string, given: unknown[]) => Promise<unknown>): ReviewsThere {
  const read = async <T>(is: (v: unknown) => v is T, id: string, call: string, ...given: unknown[]): Promise<T> => {
    const said = await asks(id, call, given);
    if (!is(said)) throw new Error("MoonVane can't read what the server says changed. One of the two may be older.");
    return said;
  };
  return {
    diff: (id, scope) => read(listOf(isDiff), id, "diff", scope),
    changed: (id) => read(listOf(isChanged), id, "changed"),
    newer: (id) => read(isCount, id, "newer"),
    blobs: (id, paths) =>
      read(
        listOf((v): v is string | null => v === null || isText(v)),
        id,
        "blobs",
        paths,
      ),
    lines: (id, blob) => read(listOf(isText), id, "lines", blob),
    image: (id, blob) => read(isText, id, "image", blob),
    async reviewed(id) {
      await asks(id, "reviewed", []);
    },
    async revert(id, path, hunk) {
      await asks(id, "revert", [path, hunk]);
    },
    async edit(id, path, hunk) {
      await asks(id, "edit", [path, hunk]);
    },
  };
}
