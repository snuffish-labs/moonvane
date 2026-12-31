// One change with everything around it hidden, whether zen mode shows it or a finding does (plans ZS and RV6c).

import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import type { Place } from "./Diffs.js";
import type { useOneFinding } from "./one-finding.js";
import { ZenMap } from "./ZenStage.js";
import type { useZen } from "./zen.js";

type Zen = ReturnType<typeof useZen>;
type One = Pick<
  ReturnType<typeof useOneFinding>,
  "on" | "where" | "file" | "leave" | "end" | "show" | "draws" | "map"
> & {
  start: (from: "chat" | "list") => void;
  card: ReactNode;
};

/** What a session's Review shows while one change is alone in it. */
export function aloneOf(zen: Zen, one: One) {
  const on = zen.on || one.on;
  return {
    on,
    /** The mark on the review, for its styles. */
    panel: on || undefined,
    atEnd: zen.atEnd,
    where: one.where ?? zen.where,
    map: one.map || <ZenMap {...zen} chapters={null} byFile />,
    /** Whether a file has a change that shows. */
    shows: (f: FileDiff) => !on || f === (one.on ? one.file : zen.file),
    draws: (f: FileDiff) => (one.on ? one.draws(f) : zen.draws(f)),
    /** The file V marks: the one whose change shows. */
    fileForV: (other: () => FileDiff | undefined) => {
      if (!one.on) return zen.fileForV(other);
      return one.file?.unchanged ? undefined : one.file;
    },
    /** Before the review goes to a place that is hidden. */
    show: (place: Place) => {
      one.show(place);
      zen.show(place);
    },
    /** All of the review shows again. */
    leave: () => {
      zen.leave();
      one.end();
    },
    startOne: (from: "chat" | "list") => {
      zen.leave();
      one.start(from);
    },
    /** Zen mode's key goes through the findings while they are the list that shows. Whether it did. */
    instead: (isListed: boolean): boolean => {
      if (one.on) one.leave();
      else if (!zen.on && isListed) one.start("list");
      else return false;
      return true;
    },
    /** What stands under the change: the finding, or what zen mode has there. */
    below: (zens: ReactNode): ReactNode => one.card || zens,
    /** What shows only while nothing is alone. */
    outside: (node: ReactNode): ReactNode => (on ? null : node),
  };
}
