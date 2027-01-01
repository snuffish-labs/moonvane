// The terminals under a session's conversation (plan LD6, docs/design/README.md "Terminal"): a tab for each, and the
// one shown. Main holds them, so they go on while this is folded.

import type { Terminal as Xterm } from "@xterm/xterm";
import { Plus } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Terminal, TerminalSize } from "../../shared/terminal.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { TERMINAL } from "../keys.js";
import { onTabKeyDown } from "../parts/tab-keys.js";
import { copy, drawTerminal, textOf } from "./screen.js";
import "./terminal.css";

/** A tab's name: the command that runs in it, by its program's own name. */
const nameOf = ({ doing }: Terminal, at: number) =>
  doing?.replace(/^\S*\/(?=[^/\s]+(\s|$))/, "") ?? (at === 0 ? "Terminal" : `Terminal ${at + 1}`);

/** One terminal, drawn anew for each. `term` has it for what acts on it. */
function Screen(props: {
  id: string | null;
  name: string;
  term: RefObject<Xterm | null>;
  /** Grows each time the keyboard is to go to it; `given` has the last time it did. */
  asked: number;
  given: RefObject<number>;
  /** The session hasn't started, so nothing in it takes the keyboard. */
  inert: boolean;
  /** Those that a page has drawn. */
  drawn: RefObject<Set<string>>;
  onSelected: (some: boolean) => void;
  onSize: (size: TerminalSize) => void;
  onError: (err: unknown) => void;
}) {
  const { id, name, term, asked, given, inert, drawn, onSelected, onSize, onError } = props;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const { term: its, end } = drawTerminal(box.current, id, !drawn.current.has(id ?? ""), { onSize, onError });
    if (id !== null) drawn.current.add(id);
    its.onSelectionChange(() => onSelected(its.hasSelection()));
    term.current = its;
    return () => {
      term.current = null;
      onSelected(false);
      end();
    };
  }, [id, term, drawn, onSelected, onSize, onError]);
  useEffect(() => {
    if (id === null || inert || given.current === asked) return;
    given.current = asked;
    term.current?.focus();
  }, [id, asked, given, inert, term]);
  useEffect(() => {
    if (term.current?.textarea) term.current.textarea.ariaLabel = name;
  }, [term, name]);
  return <div ref={box} className="kd-terminal" />;
}

/** The session's terminals as main last said, and how to open another. The first opens by itself. */
function useTerminals(session: string, onNone: () => void, onError: (err: unknown) => void) {
  const [list, setList] = useState<readonly Terminal[]>();
  const [picked, setPicked] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  /** The times you picked one or opened another. */
  const [picks, setPicks] = useState(0);
  const [size, setSize] = useState<TerminalSize | null>(null);
  /** One was opened here, or was there. */
  const had = useRef(false);
  const drawn = useRef(new Set<string>());
  const heard = useRef<readonly Terminal[]>(undefined);
  const hear = useCallback(
    (now: readonly Terminal[]) => {
      // Before the last one leaves the page, while it is still known that the keyboard was in it.
      if (now.length === 0 && had.current) return onNone();
      had.current = now.length > 0;
      // Those that are there from the start were opened before this was.
      if (!heard.current) drawn.current = new Set(now.map(({ id }) => id));
      // The keyboard goes from one that ended to the one shown in its place.
      else if (now.length < heard.current.length && document.activeElement?.closest(TERMINAL)) setPicks((n) => n + 1);
      heard.current = now;
      setList(now);
    },
    [onNone],
  );
  useEffect(() => bridge().terminal.list(session, hear), [session, hear]);
  const pick = useCallback((id: string, take = true) => {
    setPicked(id);
    if (take) setPicks((n) => n + 1);
  }, []);
  const start = useCallback(() => {
    if (size)
      bridge()
        .terminal.start(session, size)
        .then((id) => setPending(id), onError);
  }, [session, size, onError]);
  // Wait for the new terminal in `list` before taking focus, or the previous one consumes `picks` while still shown.
  useEffect(() => {
    if (pending === null || !list?.some(({ id }) => id === pending)) return;
    setPending(null);
    pick(pending);
  }, [list, pending, pick]);
  useEffect(() => {
    if (list?.length !== 0 || !size || had.current) return;
    had.current = true;
    start();
  }, [list, size, start]);
  const shown = list?.find(({ id }) => id === picked) ?? list?.at(-1);
  return { list: list ?? [], shown, drawn, picks, pick, start, setSize };
}

export function TerminalPane(props: {
  session: string;
  asked: number;
  inert: boolean;
  /** Puts what a terminal shows in the message to Claude. */
  onGive: (text: string) => void;
  onFold: () => void;
}) {
  const { session, onGive, onFold } = props;
  const chips = useKeys();
  const [error, setError] = useState<string | null>(null);
  const fail = useCallback((err: unknown) => setError(errorText(err)), []);
  const { list, shown, drawn, picks, pick, start, setSize } = useTerminals(session, onFold, fail);
  const term = useRef<Xterm | null>(null);
  const given = useRef(0);
  const [selected, setSelected] = useState(false);
  const open = () => {
    setError(null);
    start();
  };
  const give = () => {
    const text = term.current && textOf(term.current);
    if (text) onGive(text);
  };
  const end = () => {
    if (shown) bridge().terminal.end(shown.id).catch(fail);
  };
  const actions: MenuAction[][] = [
    [
      { label: "Copy", disabled: !selected, onSelect: () => term.current && copy(term.current) },
      { label: "Give to Claude", onSelect: give },
    ],
    [
      { label: "New terminal", onSelect: open },
      { label: "End this terminal", destructive: true, onSelect: end },
    ],
  ];
  const ids = list.map(({ id }) => id);
  const at = shown ? ids.indexOf(shown.id) : 0;
  return (
    <>
      <div className="kd-terminals-head">
        <div
          className="kd-terminals-tabs"
          role="tablist"
          aria-label="Terminals"
          onKeyDown={(e) => onTabKeyDown(e, ids, shown?.id ?? null, (id) => pick(id, false))}
        >
          {list.map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t === shown}
              tabIndex={t === shown ? 0 : -1}
              className="kd-stage-tab"
              onClick={() => pick(t.id)}
            >
              <span className="kd-stage-tab-name" title={t.doing ?? undefined}>
                {nameOf(t, i)}
              </span>
            </button>
          ))}
        </div>
        <Button variant="secondary" aria-label="New terminal" title="New terminal" onClick={open}>
          <Plus className="kd-surf-icon" aria-hidden="true" />
        </Button>
        <span className="kd-terminals-acts">
          <Button variant="secondary" disabled={!shown} onClick={give}>
            Give to Claude
          </Button>
          <Button variant="secondary" onClick={onFold}>
            Fold
            <Kbd keys={chips("session.shell")} />
          </Button>
        </span>
      </div>
      {(error ?? shown?.ended) && (
        <p className="kd-stage-alert" role="alert">
          {error ?? shown?.ended}
        </p>
      )}
      <ContextMenu
        drawn
        className="kd-terminal-area"
        role="tabpanel"
        aria-label={shown ? nameOf(shown, at) : "Terminal"}
        top={{ kind: "none", label: "Terminal" }}
        groups={actions}
      >
        <Screen
          key={shown?.id ?? "none"}
          id={shown?.id ?? null}
          name={shown ? nameOf(shown, at) : "Terminal"}
          term={term}
          asked={props.asked + picks}
          given={given}
          inert={props.inert}
          drawn={drawn}
          onSelected={setSelected}
          onSize={setSize}
          onError={fail}
        />
      </ContextMenu>
    </>
  );
}
