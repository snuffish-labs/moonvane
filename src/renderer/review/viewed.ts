import type { FileDiff } from "@moonvane/core";

/** Each file marked viewed, with its blob then: a file Claude edits again gets a new blob and comes back. */
export type Viewed = ReadonlyMap<string, string | null>;

export const isViewed = (viewed: Viewed, f: FileDiff) => viewed.has(f.path) && viewed.get(f.path) === f.blob;
export const isChanged = (viewed: Viewed, f: FileDiff) => viewed.has(f.path) && viewed.get(f.path) !== f.blob;
