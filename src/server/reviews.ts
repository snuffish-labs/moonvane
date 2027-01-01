// What changed in the folders of a server's sessions, read where they are by what reads those on the computer MoonVane
// runs on (decision 2922). MoonVane asks over its line, and nothing has to be pushed or copied for it.

import { join } from "node:path";
import { hunkOf } from "@moonvane/core/diff";
import type { ControlOpts } from "@moonvane/core/server-control";
import { parseReviewScope, Reviews } from "../main/sessions/review.js";
import { ReviewPoints } from "../main/sessions/review-points.js";

const isText = (value: unknown): value is string => typeof value === "string";

/** `state`: the folder where the service keeps what is its own. */
export async function reviewsIn(state: string): Promise<ControlOpts["reviews"]> {
  const points = new ReviewPoints(join(state, "review-points.json"), (err) => {
    process.stderr.write(`moonvane: can't keep where reviews start from: ${(err as Error).message}\n`);
  });
  // The sessions go on without it: their reviews start over, as from a server that is new.
  await points.load().catch((err: Error) => {
    process.stderr.write(`moonvane: can't read where reviews start from: ${err.message}\n`);
  });
  // The folder too: a server that has no session left counts them anew.
  const keys = new Map<string, string>();
  const reviews = new Reviews(undefined, {
    of: (id) => points.of(keys.get(id) ?? ""),
    keep: (id, starts) => {
      const key = keys.get(id);
      if (key) points.keep(key, starts, new Set(keys.values()));
    },
  });
  const calls: Record<string, (id: string, given: unknown[]) => Promise<unknown>> = {
    diff: (id, [scope]) => reviews.diff(id, parseReviewScope(scope)),
    changed: (id) => reviews.changed(id),
    newer: (id) => reviews.newer(id),
    reviewed: (id) => reviews.reviewed(id),
    blobs: (id, [paths]) => reviews.blobs(id, Array.isArray(paths) ? paths.filter(isText) : []),
    lines: (id, [blob]) => reviews.lines(id, String(blob)),
    image: (id, [blob]) => reviews.image(id, String(blob)),
    revert: (id, [path, hunk]) => reviews.revert(id, String(path), hunkOf(hunk)),
    edit: (id, [path, hunk]) => reviews.edit(id, String(path), hunkOf(hunk)),
  };
  return {
    heard(id, its) {
      if (its === null) {
        keys.delete(id);
        return reviews.prune(new Set(keys.keys()));
      }
      if (!keys.has(id)) {
        keys.set(id, `${id} ${its.folder}`);
        void reviews.track(id, its.folder);
      }
      if (its.msg) reviews.heard(id, its.msg);
    },
    async asks(id, call, given) {
      const does = Object.hasOwn(calls, call) ? calls[call] : undefined;
      if (!does) throw new Error("The MoonVane on the server can't do that with a review.");
      // A word that gives nothing was still done.
      return (await does(id, given)) ?? null;
    },
    stops() {
      points.freezeForQuit();
      return points.flushed();
    },
  };
}
