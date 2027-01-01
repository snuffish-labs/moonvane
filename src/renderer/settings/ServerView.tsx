// The server's own view, in a terminal on its page in Settings (plan SV8, board SV-view). Main holds the terminal, so
// what runs in it goes on while you are elsewhere.

import type { Terminal as Xterm } from "@xterm/xterm";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnServerBridge } from "../../shared/ipc.js";
import { SERVER_VIEW, type Terminal, type TerminalSize, type ViewWord } from "../../shared/terminal.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { copy, drawTerminal, serverTheme } from "../terminal/screen.js";
import "../terminal/terminal.css";

/** ⇧⇥ goes back to the page's other half. ⇥ itself completes a word in the view. */
const LOOK = { colours: serverTheme, leaves: (e: KeyboardEvent) => e.key === "Tab" && e.shiftKey };

/** The terminal of the view: the one that is open, or a new one once it is known how much fits in it. */
function useView(open: OwnServerBridge["view"], word: ViewWord | null, onBack: () => void) {
  const [list, setList] = useState<readonly Terminal[]>();
  const [size, setSize] = useState<TerminalSize | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Those that were there before this asked for one. */
  const drawn = useRef(new Set<string>());
  const asked = useRef(false);
  const fail = useCallback((err: unknown) => setError(errorText(err)), []);
  useEffect(() => bridge().terminal.list(SERVER_VIEW, setList), []);
  const start = useCallback(
    (size: TerminalSize, word: ViewWord | null) => {
      setError(null);
      open(size, word).then(setId, fail);
    },
    [open, fail],
  );
  useEffect(() => {
    if (!list || !size || asked.current) return;
    asked.current = true;
    drawn.current = new Set(list.map(({ id }) => id));
    start(size, word);
  }, [list, size, word, start]);
  const its = list?.find((one) => one.id === id);
  // You left it with `q`, or the server got its newer MoonVane.
  const isOver = id !== null && list !== undefined && its === undefined;
  useEffect(() => {
    if (isOver) onBack();
  }, [isOver, onBack]);
  const again = () => {
    setId(null);
    if (size) start(size, null);
  };
  return { id, drawn, error: error ?? its?.ended ?? null, again, setSize, fail };
}

export function ServerView(props: {
  name: string;
  open: OwnServerBridge["view"];
  /** What it opens on. */
  word: ViewWord | null;
  /** To the page's other half: you asked for it, or the view ended as it should. */
  onBack: () => void;
}) {
  const { name, open, word, onBack } = props;
  const { id, drawn, error, again, setSize, fail } = useView(open, word, onBack);
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Xterm | null>(null);
  const [selected, setSelected] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const { term: its, end } = drawTerminal(
      box.current,
      id,
      !drawn.current.has(id ?? ""),
      { onSize: setSize, onError: fail },
      LOOK,
    );
    if (id !== null) drawn.current.add(id);
    its.onSelectionChange(() => setSelected(its.hasSelection()));
    if (its.textarea) its.textarea.ariaLabel = `The view of ${name}`;
    term.current = its;
    its.focus();
    return () => {
      term.current = null;
      setSelected(false);
      end();
    };
  }, [id, drawn, name, setSize, fail]);
  return (
    <>
      {error && (
        <div className="kd-server-over">
          <p className="kd-settings-error" role="alert">
            {error}
          </p>
          <Button variant="secondary" onClick={again}>
            Try again
          </Button>
        </div>
      )}
      <ContextMenu
        drawn
        className="kd-terminal-area kd-server-view"
        top={{ kind: "none", label: `The view of ${name}` }}
        groups={[
          [
            { label: "Copy", disabled: !selected, onSelect: () => term.current && copy(term.current) },
            { label: "Back to Settings", onSelect: onBack },
          ],
        ]}
      >
        <div ref={box} className="kd-terminal" />
      </ContextMenu>
    </>
  );
}
