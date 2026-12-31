// A review skill's findings one at a time (plan RV6c, board RV-session-one): the change one is about, alone as in zen
// mode, with the finding and your answer to it under that. It starts from the chat's card or from the findings' list, and
// ends back there.

import { type KeyboardEvent, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { actOf, useKeys } from "../bound-keys.js";
import { isSelecting, REVEAL } from "../code/code-field.js";
import { typing } from "../keys.js";
import type { Spot } from "./comments.js";
import type { Place } from "./Diffs.js";
import { DraftLook } from "./Drafts.js";
import { Facts, FindingName } from "./Finding.js";
import { type Found, labelOf } from "./own-findings.js";
import type { ShownFile } from "./unchanged.js";
import { ZenBars } from "./ZenStage.js";
import { placeOfEl } from "./zen.js";
import { hunkAt } from "./zen-stops.js";
import "./zen.css";

type Back = "chat" | "list";

/** Which finding shows alone, and what the review around it shows meanwhile. */
export function useOneFinding(props: {
  found: readonly Found[];
  /** Where each shows, as `Told` has it. */
  places: ReadonlyMap<number, Spot | null> | null;
  /** The files that show. */
  files: readonly ShownFile[];
  root: RefObject<HTMLElement | null>;
  go: (place: Place) => boolean;
  /** Told of each it comes to. */
  onAt: (n: number) => void;
  onAnswer: (f: Found, ticked: boolean) => void;
  onEdit: (f: Found) => void;
  /** What to do before another may take this one's place: back to its words, while you change them. */
  holds: () => boolean;
  /** Goes back to where it started: the chat, or this finding in the list. */
  onBack: (to: Back, f: Found) => void;
  mac: boolean;
}) {
  const { found, places, files, root, go, onAt, onAnswer, onEdit, holds, onBack, mac } = props;
  const [at, setAt] = useState<{ n: number; back: Back } | null>(null);
  // One that was sent or put away meanwhile leaves the review as it is.
  const shown = found.find((f) => f.n === at?.n);
  const n = shown?.n;
  const isOn = shown !== undefined;
  const index = shown ? found.indexOf(shown) : -1;
  const next = shown && found[index + 1];
  const place = (n !== undefined && places?.get(n)) || null;
  const file = files.find((f) => f.path === place?.path);
  const hunk = file && place ? hunkAt(file, place.line, place.removed) : -1;
  const isPlaced = places !== null;

  const to = (f: Found | undefined) => {
    if (!f || !at || holds()) return;
    onAt(f.n);
    setAt({ ...at, n: f.n });
  };
  // At once: what ends it goes on to something it hides.
  const end = () => at && flushSync(() => setAt(null));
  const leave = () => {
    if (!at || !shown || holds()) return;
    end();
    onBack(at.back, shown);
  };
  const answer = (ticked: boolean) => {
    if (!shown || holds()) return;
    onAnswer(shown, ticked);
    if (next) to(next);
    else leave();
  };

  // The cursor starts on its line, and the keys go with it.
  const latest = useRef({ place, go });
  latest.current = { place, go };
  useEffect(() => {
    if (n === undefined || !isPlaced) return;
    // Going there can draw the line first, which React can't do during an effect.
    queueMicrotask(() => {
      const { place, go } = latest.current;
      if (place) go(place);
      else root.current?.querySelector<HTMLElement>(ONE)?.focus({ preventScroll: true });
    });
  }, [n, isPlaced, root]);

  // What the review goes to elsewhere shows: a comment being written, a match, the next file.
  const isHidden = (to: { path: string; hunk: number } | null) =>
    isOn && to !== null && (to.path !== file?.path || (hunk !== -1 && to.hunk !== hunk));
  const hides = useRef(isHidden);
  hides.current = isHidden;
  useEffect(() => {
    const review = root.current;
    if (!isOn || !review) return;
    const onReveal = (e: Event) => {
      if (hides.current(placeOfEl(e.target as Element))) flushSync(() => setAt(null));
    };
    review.addEventListener(REVEAL, onReveal);
    return () => review.removeEventListener(REVEAL, onReveal);
  }, [isOn, root]);

  return {
    on: isOn,
    file,
    where: isOn ? `finding ${index + 1} of ${found.length}` : null,
    start: (f: Found | undefined, back: Back) => {
      if (!f) return;
      onAt(f.n);
      setAt({ n: f.n, back });
    },
    leave,
    end,
    /** Before the review goes to a place: one it hides ends it. */
    show: ({ path, line, removed }: Place) => {
      const its = files.find((f) => f.path === path);
      if (isHidden({ path, hunk: its ? hunkAt(its, line, removed) : -1 })) end();
    },
    /** What a file shows: the change it is about, or all of them where its line is in none. */
    draws: (f: ShownFile) => {
      if (!isOn) return {};
      if (f !== file) return { only: null };
      return { shut: undefined, ...(hunk !== -1 && { only: hunk }) };
    },
    map: isOn && (
      <ZenBars
        label={`Finding ${index + 1} of ${found.length}`}
        at={index}
        runs={found.map((f) => ({ key: String(f.n), name: f.finding.title, count: 1 }))}
      />
    ),
    /** `box`: its words being changed, in the buttons' place. */
    card: (box: ReactNode) =>
      shown && (
        <OneFinding
          found={shown}
          isOff={isPlaced && !file}
          next={next ? `Next: ${next.finding.title}` : `Then back to the ${at?.back ?? "list"}`}
          onAnswer={answer}
          onEdit={() => onEdit(shown)}
          box={box}
          mac={mac}
        />
      ),
    onKey: (e: KeyboardEvent): boolean => {
      const el = e.target as Element;
      if (!shown || typing(el) || el.closest('[role="dialog"]')) return false;
      const isBare = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
      const fixed = { j: () => to(next), k: () => to(found[index - 1]), Escape: leave, Enter: () => answer(true) };
      // On a button ↵ presses that, and with code selected it comments on it.
      const isIts = isBare && !(e.key === "Enter" && (el.closest("button, a") || isSelecting()));
      const act =
        (isIts && fixed[e.key as keyof typeof fixed]) ||
        actOf(
          e.nativeEvent,
          {
            "review.nextAnswer": () => to(next),
            "review.fix": () => answer(true),
            "review.settle": () => answer(false),
            "review.edit": () => onEdit(shown),
          },
          mac,
        );
      if (!act) return false;
      e.preventDefault();
      // The sidebar's lists listen for J and K on the window.
      e.stopPropagation();
      // Held down, it would go on to findings you haven't read.
      if (!e.repeat) act();
      return true;
    },
  };
}

const ONE = ".kd-one-finding";

function OneFinding(props: {
  found: Found;
  /** None of the files that show has its line. */
  isOff: boolean;
  /** Where your answer takes you. */
  next: string;
  onAnswer: (ticked: boolean) => void;
  onEdit: () => void;
  box: ReactNode;
  mac: boolean;
}) {
  const { found, isOff, next, onAnswer, onEdit, box, mac } = props;
  const { finding, by } = found;
  const look = useContext(DraftLook);
  const chips = useKeys(mac);
  return (
    <section className="kd-one-finding" aria-label={labelOf(found)} tabIndex={-1}>
      {isOff && (
        <p className="kd-review-thread-where">
          {finding.path}, line {finding.line} · not in these changes
        </p>
      )}
      <header className="kd-draft-head">
        <Spark size={12} />
        <FindingName finding={finding} note={by} />
      </header>
      <Facts finding={finding} look={look} />
      {box || (
        <p className="kd-zen-next">
          <Button variant="primary" kbd="↵" onClick={() => onAnswer(true)}>
            Fix it
          </Button>
          <Button variant="secondary" kbd={chips("review.edit")} onClick={onEdit}>
            Edit
          </Button>
          <Button variant="quiet" kbd={chips("review.settle")} onClick={() => onAnswer(false)}>
            Leave it
          </Button>
          <span>{next}</span>
        </p>
      )}
    </section>
  );
}
