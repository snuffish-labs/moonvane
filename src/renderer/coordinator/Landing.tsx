// A coordinator's Landing (plan CO14, board CO-landing): its sessions in the order to push them in, and why each stands
// there. Main works the order out from git and keeps the one you set. Nothing here sends anything.

import { type MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import type { Landing } from "../../shared/landing.js";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../chat/answer-key.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { Badge } from "../surface/Badge.js";
import { RowWords } from "../surface/primitives.js";
import { Empty, Problem } from "../surface/States.js";
import { errorText } from "../window/actions.js";
import { nameOf } from "../window/sessions.js";
import { Card } from "./Card.js";
import { type LandingLine, linesOf } from "./landing-words.js";
import { startedBy } from "./overview-words.js";
import "./rules.css";
import "./landing.css";

/** The order now and after each change, or why it can't be read; null for neither yet. */
function useLanding(source: MoonVaneBridge["landing"], id: string) {
  const [landing, setLanding] = useState<Landing | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => source.on(id, setLanding, (err) => setUnread(errorText(err))), [source, id]);
  return { landing, unread };
}

/** A session's row, which opens it. A click on its number picks it for the buttons instead, as focus does. */
function Row(props: {
  line: LandingLine;
  place: number;
  picked: boolean;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { line, place, picked, onPick, onOpen } = props;
  const { id } = line.session.info;
  const click = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest(".kd-landing-place")) onPick(id);
    else onOpen(line.now.info.id);
  };
  return (
    <div className="kd-surf-row" data-clicks data-tone={picked ? "accent" : undefined}>
      <button
        type="button"
        className="kd-surf-row-main"
        data-landing={id}
        aria-current={picked || undefined}
        onFocus={() => onPick(id)}
        onClick={click}
      >
        <RowWords
          icon={
            <span className="kd-landing-place" title="Pick it to move">
              {place}
            </span>
          }
          title={nameOf(line.session.info)}
          subtitle={line.why}
        />
      </button>
      <span className="kd-surf-row-beside">
        {line.badges.map(({ tone, text }) => (
          <Badge key={text} tone={tone}>
            {text}
          </Badge>
        ))}
      </span>
    </div>
  );
}

function Order(props: {
  lines: readonly LandingLine[];
  onMove: (session: string, by: 1 | -1) => Promise<void>;
  onOpen: (session: string) => void;
}) {
  const { lines, onMove, onOpen } = props;
  const card = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  /** The session you moved last, until its row stands in its new place. */
  const moved = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const last = lines.length - 1;
  const at = lines.findIndex((l) => l.session.info.id === picked);
  const order = lines.map((l) => l.session.info.id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `order` is what tells that the row has moved.
  useLayoutEffect(() => {
    const line = lines[at];
    if (moved.current === null || moved.current !== line?.session.info.id) return;
    moved.current = null;
    setSaid(`${nameOf(line.session.info)} is now ${at + 1} of ${lines.length}`);
    // A row that is put elsewhere loses the focus, and so does a button that turns off.
    if (document.activeElement === document.body)
      card.current?.querySelector<HTMLElement>(`[data-landing="${line.session.info.id}"]`)?.focus();
  }, [order]);
  /** With none picked, down takes the first and up the last. */
  const from = (by: 1 | -1) => (at >= 0 ? at : by === 1 ? 0 : last);
  const can = (by: 1 | -1) => last > 0 && lines[from(by) + by] !== undefined;
  const move = (by: 1 | -1) => {
    const session = lines[from(by)]?.session.info;
    if (!session || !can(by)) return;
    setProblem(null);
    setPicked(session.id);
    moved.current = session.id;
    onMove(session.id, by).catch((err: unknown) => {
      moved.current = null;
      setProblem(`${nameOf(session)}: ${errorText(err)}`);
    });
  };
  const act = useRef(move);
  act.current = move;
  const down = useCallback(() => act.current(1), []);
  const up = useCallback(() => act.current(-1), []);
  useSingleKey(true, "j", down);
  useSingleKey(true, "k", up);
  return (
    <>
      <div ref={card}>
        <Card title="Order">
          {lines.map((line, i) => {
            const { id } = line.session.info;
            return <Row key={id} line={line} place={i + 1} picked={id === picked} onPick={setPicked} onOpen={onOpen} />;
          })}
        </Card>
      </div>
      {problem && <Problem title="Couldn't move a session.">{problem}</Problem>}
      <div className="kd-surf-hstack">
        <Button variant="secondary" kbd="J" disabled={!can(1)} onClick={down}>
          Move down
        </Button>
        <Button variant="secondary" kbd="K" disabled={!can(-1)} onClick={up}>
          Move up
        </Button>
        <span className="kd-sr-only" role="status">
          {said}
        </span>
      </div>
      <p className="kd-surf-meta">Nothing is pushed from here. Push each branch from its session, in this order.</p>
    </>
  );
}

export function LandingPage(props: {
  /** The coordinator's session. */
  id: string;
  sessions: readonly SessionSnapshot[];
  source: MoonVaneBridge["landing"];
  /** Shows a session. */
  onOpen: (session: string) => void;
}) {
  const { id, sessions, source, onOpen } = props;
  const { landing, unread } = useLanding(source, id);
  const members = startedBy(sessions, id);
  const lines = landing ? linesOf(landing, sessions) : [];
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Landing" tabIndex={0}>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Landing</h2>
          <p className="kd-surf-meta">
            {landing?.yours ? "The order to push in, your order" : "The order to push in, from the merge forecast"}
          </p>
        </header>
        {unread !== null && <Problem title="Couldn't read the order.">{unread}</Problem>}
        {landing?.problem !== undefined && <Problem title="Couldn't tell how they merge.">{landing.problem}</Problem>}
        {members.length === 0 ? (
          <Empty icon="list">Nothing to land yet. No session has started.</Empty>
        ) : lines.length > 0 ? (
          <Order lines={lines} onMove={(session, by) => source.move(id, session, by)} onOpen={onOpen} />
        ) : (
          unread === null && <p role="status">Working out the order from git.</p>
        )}
      </div>
    </div>
  );
}
