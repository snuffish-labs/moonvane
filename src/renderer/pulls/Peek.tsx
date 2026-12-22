import type { Definitions, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Code } from "../../ui/components/Diff.js";
import { type Definition, definitionsOf } from "../review/definition.js";
import { markedUnder, type NamePlace, namesByFocus, namesSelected, namesUnder, type Pointer } from "./name-at.js";

/** How long the pointer rests on a name before the peek opens, and how long it may be off both before it closes. */
const REST_MS = 400;
const LEAVE_MS = 300;
/** The lines the peek shows around a declaration: its comment above, and the start of its body. */
const ABOVE = 3;
const BELOW = 9;

type Answer =
  | { state: "looking" }
  | { state: "error"; message: string }
  | { state: "no-clone" }
  | { state: "found"; all: Definition[]; more: boolean };

type Peek = { place: NamePlace; by: "pointer" | "keys"; answer: Answer };

type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** Whether an answer is worth opening for a pointer that only rested on a name. */
const says = (a: Answer) => a.state !== "found" || a.all.length > 0;

/**
 * Peeking at a definition from the diff (plan RX18): resting the pointer on a function's or a type's name, or gd, which
 * also takes any other name on the line. `find` is main's search in the pull request's clone.
 */
export function usePeek(props: {
  pull: Ref;
  find: ((pull: Ref, name: string, path: string) => Promise<Definitions>) | undefined;
  /** The files the diff shows, which say whether the pull request adds a line. */
  files: readonly FileDiff[];
}) {
  const { pull, find, files } = props;
  const [peek, setPeek] = useState<Peek | null>(null);
  const [open, setOpen] = useState(false);
  // Where the pointer last moved; none once the focus moved after it, so gd reads what you used last.
  const pointer = useRef<Pointer | null>(null);
  // The names gd goes through while the peek is open.
  const turn = useRef<{ names: NamePlace[]; at: number }>({ names: [], at: 0 });
  // An answer to an older question is dropped.
  const asked = useRef(0);
  const resting = useRef<number | undefined>(undefined);
  const leaving = useRef<number | undefined>(undefined);
  const saidNoClone = useRef(false);
  const stopTimers = () => {
    window.clearTimeout(resting.current);
    window.clearTimeout(leaving.current);
    leaving.current = undefined;
  };
  useEffect(
    () => () => {
      window.clearTimeout(resting.current);
      window.clearTimeout(leaving.current);
    },
    [],
  );
  /** Closes a peek the pointer left; the name it may rest on by now still opens its own. */
  const hide = () => {
    leaving.current = undefined;
    asked.current += 1;
    setOpen(false);
  };
  const close = () => {
    stopTimers();
    hide();
  };
  const show = (next: Peek) => {
    setPeek(next);
    setOpen(true);
  };
  const answerFor = async (search: NonNullable<typeof find>, place: NamePlace): Promise<Answer> => {
    try {
      const found = await search(pull, place.name, place.path);
      if (found.state === "no-clone") return found;
      return { state: "found", all: await definitionsOf(place, found.files), more: found.more };
    } catch (err) {
      return { state: "error", message: err instanceof Error ? err.message : String(err) };
    }
  };
  /** Whether the pointer that rested on `place` still is there, and `answer` is news to someone who didn't ask. */
  const wanted = (place: NamePlace, answer: Answer): boolean => {
    if (!pointer.current || markedUnder(pointer.current)?.name !== place.name || !says(answer)) return false;
    if (answer.state !== "no-clone") return true;
    const first = !saidNoClone.current;
    saidNoClone.current = true;
    return first;
  };
  const lookAt = async (place: NamePlace, by: Peek["by"]) => {
    if (!find) return;
    stopTimers();
    asked.current += 1;
    const mine = asked.current;
    if (by === "keys") show({ place, by, answer: { state: "looking" } });
    const answer = await answerFor(find, place);
    if (asked.current === mine && (by === "keys" || wanted(place, answer))) show({ place, by, answer });
  };
  const rest = () => {
    const place = pointer.current && markedUnder(pointer.current);
    if (place && !(open && peek?.place.name === place.name)) void lookAt(place, "pointer");
  };
  const inPeek = (target: EventTarget) => target instanceof Element && target.closest(".kd-peek") !== null;
  const leaveSoon = () => {
    if (open && peek?.by === "pointer") leaving.current ??= window.setTimeout(hide, LEAVE_MS);
  };
  const onPointer = (e: MouseEvent) => {
    window.clearTimeout(resting.current);
    if (inPeek(e.target)) {
      stopTimers();
      return;
    }
    pointer.current = { over: e.target as Element, x: e.clientX, y: e.clientY };
    // A press picks a line or selects text, and a peek gd opened stays until it is closed.
    if (e.type !== "mousemove" || e.buttons !== 0 || (open && peek?.by === "keys")) return;
    if (open && markedUnder(pointer.current)?.name === peek?.place.name) stopTimers();
    else leaveSoon();
    resting.current = window.setTimeout(rest, REST_MS);
  };
  /** gd: the next name in turn while its peek is open, else the first; what to say when there is none. */
  const lookUp = (): string | null => {
    const { names, at } = turn.current;
    const again = open && peek?.by === "keys" && names.length > 0;
    if (again) turn.current = { names, at: (at + 1) % names.length };
    else {
      const selected = namesSelected();
      const under = pointer.current ? namesUnder(pointer.current) : [];
      turn.current = { names: [selected, under, namesByFocus()].find((l) => l.length > 0) ?? [], at: 0 };
    }
    const place = turn.current.names[turn.current.at];
    if (!place) return "No name to look up here";
    // A peek the pointer opened didn't take the focus, and an open one takes it no more by itself.
    if (open) document.querySelector<HTMLElement>(".kd-peek")?.focus();
    void lookAt(place, "keys");
    return null;
  };
  return {
    lookUp,
    pointer: {
      onMouseMove: onPointer,
      onClick: onPointer,
      onMouseLeave: () => {
        window.clearTimeout(resting.current);
        pointer.current = null;
        leaveSoon();
      },
    },
    onFocus: () => {
      pointer.current = null;
    },
    /** Esc closes an open peek and nothing else: caught on its way in, before a box where you write drops its text. */
    onKeyDownCapture: (e: KeyboardEvent) => {
      if (!open || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    /** The review's other keys, which hear none that are pressed in the peek. */
    keys: (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
      if (!inPeek(e.target)) others(e);
    },
    view: (
      <Popover open={open} onOpenChange={(next) => !next && close()}>
        {peek && (
          <PopoverContent
            className="kd-peek"
            side="bottom"
            align="start"
            anchor={peek.place.at}
            aria-label={`Definition of ${peek.place.name}`}
            // A pointer resting on a name leaves the focus where you type or read.
            initialFocus={peek.by === "keys" ? "content" : "none"}
          >
            <PeekBody
              key={`${peek.place.name} ${peek.answer.state}`}
              name={peek.place.name}
              answer={peek.answer}
              files={files}
              onClose={close}
            />
          </PopoverContent>
        )}
      </Popover>
    ),
  };
}

const addedLine = (files: readonly FileDiff[], { path, line }: Definition) =>
  files.some((f) => f.path === path && f.hunks.some((h) => h.lines.some((l) => l.kind === "add" && l.new === line)));

function PeekBody(props: { name: string; answer: Answer; files: readonly FileDiff[]; onClose: () => void }) {
  const { name, answer, files, onClose } = props;
  const all = answer.state === "found" ? answer.all : [];
  const [picked, setPicked] = useState<Definition | null>(null);
  const pick = (to: Definition | null, from: HTMLElement) => {
    // The pressed button goes away: the peek takes the focus, so its keys and Tab go on from there.
    from.closest<HTMLElement>(".kd-peek")?.focus();
    setPicked(to);
  };
  const shown = picked ?? (all.length === 1 ? all[0] : undefined);
  return (
    <>
      <header className="kd-peek-head">
        <span className="kd-peek-where">
          {shown ? `${shown.path}:${shown.line}` : all.length > 0 ? `${all.length} declarations of ${name}` : name}
        </span>
        {shown && (
          <span className="kd-pill" data-state={addedLine(files, shown) ? "done" : undefined}>
            {addedLine(files, shown) ? "new in this PR" : "not changed here"}
          </span>
        )}
        {picked && (
          <Button variant="quiet" onClick={(e) => pick(null, e.currentTarget)}>
            All {all.length}
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </header>
      {shown ? <Around at={shown} /> : <Candidates name={name} all={all} onPick={pick} />}
      <Note name={name} answer={answer} />
    </>
  );
}

/** What the peek says besides code: that it looks, found nothing or not everything, or couldn't look. */
function Note({ name, answer }: { name: string; answer: Answer }) {
  if (answer.state === "error")
    return (
      <p className="kd-review-error" role="alert">
        Couldn't look for {name}: {answer.message}
      </p>
    );
  const text = noteOf(name, answer);
  return (
    text && (
      <p className="kd-review-note" role="status">
        {text}
      </p>
    )
  );
}

function noteOf(name: string, answer: Exclude<Answer, { state: "error" }>): string | null {
  if (answer.state === "looking") return `Looking for ${name}…`;
  if (answer.state === "no-clone")
    return "MoonVane has no copy of this pull request's code yet. It comes with Claude's read.";
  const missed = answer.more ? "There were more matches than MoonVane reads." : "";
  if (answer.all.length > 0) return missed || null;
  return `No declaration of ${name} found in this pull request's code. ${missed}`.trim();
}

function Candidates(props: {
  name: string;
  all: readonly Definition[];
  onPick: (d: Definition, from: HTMLElement) => void;
}) {
  if (props.all.length === 0) return null;
  return (
    <ul className="kd-peek-list" aria-label={`Declarations of ${props.name}`}>
      {props.all.map((d) => (
        <li key={`${d.path}:${d.line}`}>
          <button type="button" className="kd-peek-pick" onClick={(e) => props.onPick(d, e.currentTarget)}>
            <span className="kd-peek-where">
              {d.path}:{d.line}
            </span>
            <code className="kd-peek-text">
              <Tokens line={d.lines[d.line - 1] ?? []} />
            </code>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The code around a declaration, with its line marked. */
function Around({ at }: { at: Definition }) {
  const first = Math.max(1, at.line - ABOVE);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
    <pre className="kd-peek-code" tabIndex={0}>
      {at.lines
        .slice(first - 1, at.line + BELOW)
        .map((line, i) => ({ line, no: first + i }))
        .map(({ line, no }) => (
          <span key={no} className="kd-peek-line" data-at={no === at.line || undefined}>
            <span className="kd-peek-no">{no}</span>
            <code className="kd-peek-text">
              <Tokens line={line} />
            </code>
          </span>
        ))}
    </pre>
  );
}

const Tokens = ({ line }: { line: Definition["lines"][number] }) =>
  line.map((t, i) =>
    t.role ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
      <Code key={i} kind={t.role}>
        {t.text}
      </Code>
    ) : (
      t.text
    ),
  );
