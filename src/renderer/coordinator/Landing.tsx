// A coordinator's Landing (plan CO14, board CO-landing): its sessions in the order to push them in, and why each stands
// there, and the button that pushes them, for each repository it works in. Main works the order out from git and keeps
// the one you set, and checks once more, as you press, that what stood here may be pushed.

import { numberOfKey } from "@moonvane/pulls/protocol";
import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { foldersOf, startedInOf } from "../../shared/folders.js";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import { type Landing, type LandingRow, shownIn } from "../../shared/landing.js";
import { shortName } from "../../shared/session-name.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { useAnswerKey, useShortcut, useSingleKey } from "../answer-key.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { Badge } from "../surface/Badge.js";
import { RowWords } from "../surface/primitives.js";
import { Problem } from "../surface/States.js";
import { nameOf } from "../window/sessions.js";
import { Card } from "./Card.js";
import {
  buttonWords,
  footWords,
  isSent,
  type LandingLine,
  linesOf,
  pressOf,
  pushWords,
  readyIn,
  readyWords,
  signInWords,
} from "./landing-words.js";
import { startedBy } from "./overview-words.js";
import { PerFolder } from "./PerFolder.js";
import "../chat/session-links.css";
import "./rules.css";
import "./landing.css";

/** The order of each repository, now and after each change, or why none can be read; empty for neither yet. */
function useLandings(source: MoonVaneBridge["landing"], id: string) {
  const [landings, setLandings] = useState<Landing[]>([]);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => source.on(id, setLandings, (err) => setUnread(errorText(err))), [source, id]);
  return { landings, unread };
}

type PullKey = NonNullable<LandingRow["pull"]>["key"];

/** What the page leads to outside it. */
export type LandingLinks = {
  /** Shows a session. */
  onOpen: (session: string) => void;
  /** Shows a pull request. */
  onPull: (pull: PullKey) => void;
  /** Shows Pull requests. */
  onPulls: () => void;
  /** Shows where you sign in. */
  onSignIn: () => void;
  /** Tracks a repository on GitHub, so that its pull requests are listed; rejects with why it couldn't. */
  onTrack: (repository: { id: string; name: string }) => Promise<void>;
};

function failedWords({ session, toPush, toOpen }: LandingLine): string {
  const name = shortName(nameOf(session.info));
  if (toPush) return `Couldn't push ${name}.`;
  return toOpen ? `Couldn't open the pull request of ${name}.` : `${name} was pushed, but then something failed.`;
}

/** What git or the host said, and how far it came. */
function saidIn({ failed = "", toOpen }: LandingLine): string {
  if (!toOpen) return failed;
  return `${failed}${/[.!?]$/.test(failed) ? "" : "."} The branch is pushed.`;
}

/** A session's row, which opens it. A click on its number picks it for the buttons instead, as focus does. */
function Row(props: {
  line: LandingLine;
  place: number;
  picked: boolean;
  /** Commit's key commits what this one has left. */
  keyed: boolean;
  /** It is being committed, or the order is being pushed. */
  busy: boolean;
  /** It goes with the others, as you ticked it, also before main has that. */
  goes: boolean;
  /** The order is being pushed, or nothing of this one is left to send. */
  isTickOff: boolean;
  onTick: (goes: boolean) => void;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
  onPull: (pull: PullKey) => void;
  onCommit: () => void;
}) {
  const { line, place, picked, keyed, busy, goes, isTickOff, onTick, onPick, onOpen, onPull, onCommit } = props;
  const { pull } = line;
  const chips = useKeys();
  const { id } = line.session.info;
  const click = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest(".kd-landing-place")) onPick(id);
    else onOpen(line.now.info.id);
  };
  return (
    <div
      className="kd-surf-row"
      data-clicks
      data-tone={picked ? "accent" : undefined}
      data-left-out={line.leftOut || undefined}
    >
      <label
        className="kd-landing-tick"
        title={isTickOff ? undefined : goes ? "Untick it to keep it here" : "Tick it to send it with the others"}
      >
        <input
          type="checkbox"
          aria-label={`Send ${nameOf(line.session.info)}`}
          checked={goes}
          disabled={isTickOff}
          onFocus={() => onPick(id)}
          onChange={(e) => onTick(e.target.checked)}
        />
      </label>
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
        {pull && (
          <button type="button" className="kd-session-link" onClick={() => onPull(pull.key)}>
            {numberOfKey(pull.key)}
          </button>
        )}
        {line.badges.map(({ tone, text }) => (
          <Badge key={text} tone={tone}>
            {text}
          </Badge>
        ))}
        {line.files > 0 && (
          <Button
            variant="secondary"
            {...(keyed ? { kbd: chips("landing.commit") } : {})}
            disabled={busy}
            onClick={onCommit}
          >
            Commit
          </Button>
        )}
      </span>
    </div>
  );
}

/** What the button does, the button and what it leaves alone; it stands around what moves a session, `children`. */
function Push(props: {
  landing: Landing;
  lines: readonly LandingLine[];
  /** `⌘↵` presses it. */
  keys: boolean;
  /** A tick you changed isn't kept yet, so the lines don't have it. */
  isTicking: boolean;
  onPush: (landing: Landing, leaves: readonly string[]) => Promise<void>;
  links: LandingLinks;
  children: ReactNode;
}) {
  const { landing, lines, keys, isTicking, onPush, links, children } = props;
  const { host } = landing;
  const [problem, setProblem] = useState<{ title: string; why: string } | null>(null);
  /** From your press until main is done with it. */
  const [pressed, setPressed] = useState(false);
  const now = readyIn(lines);
  const press = pressOf(landing, lines);
  const sends = press === "push" || press === "open" || press === null;
  const canSend =
    sends &&
    landing.to !== null &&
    landing.pushing === undefined &&
    lines.length === landing.rows.length &&
    now !== null &&
    now.ready > 0;
  const can = !pressed && !isTicking && (canSend || !sends);
  const attempt = (what: Promise<void>, title: string) => {
    setProblem(null);
    setPressed(true);
    what.catch((err: unknown) => setProblem({ title, why: errorText(err) })).finally(() => setPressed(false));
  };
  const act = () => {
    const pull = lines.find((l) => l.pull)?.pull;
    if (press === "show") links.onPulls();
    else if (press === "sign-in") links.onSignIn();
    else if (press === "track" && pull && landing.untracked !== undefined) {
      const { untracked: name } = landing;
      attempt(links.onTrack({ id: pull.key.repositoryId, name }), `Couldn't track ${name}.`);
    } else if (now) attempt(onPush(landing, now.leaves), "Nothing was sent.");
  };
  // The window has a key of its own for Pull requests.
  useAnswerKey(can && keys && press !== "show", isMac(), act);
  const chips = useKeys();
  const kbd = press === "show" ? chips("window.pulls") : modKey(isMac(), "↵");
  const foot = footWords(landing, lines);
  return (
    <>
      {problem && <Problem title={problem.title}>{problem.why}</Problem>}
      <p role="status" title={landing.to ?? undefined}>
        {pushWords(landing, lines, Date.now())}
      </p>
      <div className="kd-surf-hstack">
        <Button variant="primary" {...(keys ? { kbd } : {})} disabled={!can} onClick={act}>
          {buttonWords(landing, lines)}
        </Button>
        {press === "push" && host !== null && !landing.pulls && (
          <Button variant="secondary" onClick={links.onSignIn}>
            {signInWords(landing)}
          </Button>
        )}
        {children}
      </div>
      {foot && <p className="kd-surf-meta">{foot}</p>}
    </>
  );
}

/** Opens what is left as pull requests that ask for a review at once, where the repository allows no drafts. */
function OpenReady(props: {
  landing: Landing;
  /** The one that couldn't be a draft. */
  line: LandingLine;
  lines: readonly LandingLine[];
  onPush: (landing: Landing, leaves: readonly string[], ready: true) => Promise<void>;
}) {
  const { landing, line, lines, onPush } = props;
  const [problem, setProblem] = useState<string | null>(null);
  const [pressed, setPressed] = useState(false);
  const now = readyIn(lines);
  const words = readyWords(line, lines);
  const open = () => {
    if (!now) return;
    setPressed(true);
    onPush(landing, now.leaves, true)
      .catch((err: unknown) => setProblem(errorText(err)))
      .finally(() => setPressed(false));
  };
  return (
    <>
      {problem && <span role="alert">{problem}</span>}
      <Button variant="secondary" disabled={pressed || words === null || landing.pushing !== undefined} onClick={open}>
        {words ?? "Open it ready for review"}
      </Button>
    </>
  );
}

function Order(props: {
  title: string;
  note?: string;
  landing: Landing;
  lines: readonly LandingLine[];
  /** `J`, `K`, `C` and `⌘↵` act here. */
  keys: boolean;
  /** `ready`: opens them ready for review, where the repository allows no drafts. */
  onPush: (landing: Landing, leaves: readonly string[], ready?: true) => Promise<void>;
  onCommit: (session: string, files: number) => Promise<void>;
  onMove: (session: string, by: 1 | -1) => Promise<void>;
  onLeaveOut: (session: string, out: boolean) => Promise<void>;
  links: LandingLinks;
}) {
  const { title, note, landing, lines, keys, onPush, onCommit, onMove, onLeaveOut, links } = props;
  const { untracked } = landing;
  // No list here has one of a repository you don't track.
  const onPull = (pull: PullKey) =>
    untracked === undefined
      ? links.onPull(pull)
      : void window.open(`https://github.com/${untracked}/pull/${pull.id}`, "_blank", "noopener");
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
  // The order is the one to push in.
  const moves = landing.pushing === undefined && last > 0 && lines.some((l) => l.toPush);
  const can = (by: 1 | -1) => moves && lines[from(by) + by] !== undefined;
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
  useSingleKey(keys, "j", down);
  useSingleKey(keys, "k", up);
  const [committing, setCommitting] = useState<string | null>(null);
  const [uncommitted, setUncommitted] = useState<{ name: string; why: string } | null>(null);
  /** The one Commit's key commits: the picked one, else the first that has something to. */
  const next = lines[at]?.files ? lines[at] : lines.find((l) => l.files > 0);
  const busy = committing !== null || landing.pushing !== undefined;
  const commit = ({ session, files }: LandingLine) => {
    if (busy) return;
    const { id } = session.info;
    setUncommitted(null);
    setCommitting(id);
    onCommit(id, files)
      .catch((err: unknown) => setUncommitted({ name: nameOf(session.info), why: errorText(err) }))
      .finally(() => setCommitting(null));
  };
  /** What you ticked (true) or unticked, by session, until main has kept it. */
  const [ticking, setTicking] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [unkept, setUnkept] = useState<{ name: string; why: string } | null>(null);
  const tick = ({ session }: LandingLine, goes: boolean) => {
    const { id } = session.info;
    setUnkept(null);
    setTicking((now) => new Map(now).set(id, goes));
    onLeaveOut(id, !goes)
      .catch((err: unknown) => setUnkept({ name: nameOf(session.info), why: errorText(err) }))
      .finally(() => setTicking((now) => new Map([...now].filter(([one, last]) => one !== id || last !== goes))));
  };
  useShortcut(keys && next !== undefined && !busy, "landing.commit", () => next && commit(next));
  return (
    <>
      <div ref={card}>
        <Card title={title} {...(note === undefined ? {} : { note })}>
          {lines.map((line, i) => {
            const { id } = line.session.info;
            return (
              <Fragment key={id}>
                <Row
                  {...{ line, busy }}
                  onOpen={links.onOpen}
                  onPull={onPull}
                  place={i + 1}
                  picked={id === picked}
                  keyed={keys && line === next}
                  goes={ticking.get(id) ?? !line.leftOut}
                  isTickOff={landing.pushing !== undefined || isSent(line)}
                  onTick={(goes) => tick(line, goes)}
                  onPick={setPicked}
                  onCommit={() => commit(line)}
                />
                {line.failed !== undefined && (
                  <Problem
                    title={failedWords(line)}
                    action={line.noDrafts && <OpenReady {...{ landing, line, lines, onPush }} />}
                  >
                    {line.toPush ? <div className="kd-landing-said">{line.failed}</div> : saidIn(line)}
                  </Problem>
                )}
              </Fragment>
            );
          })}
        </Card>
      </div>
      {problem && <Problem title="Couldn't move a session.">{problem}</Problem>}
      {unkept && <Problem title={`Couldn't keep your choice for ${unkept.name}.`}>{unkept.why}</Problem>}
      {uncommitted && (
        <Problem title={`Couldn't commit ${uncommitted.name}.`}>
          <div className="kd-landing-said">{uncommitted.why}</div>
        </Problem>
      )}
      <Push {...{ landing, lines, keys, onPush, links }} isTicking={ticking.size > 0}>
        <Button variant="secondary" {...(keys ? { kbd: "J" } : {})} disabled={!can(1)} onClick={down}>
          Move down
        </Button>
        <Button variant="secondary" {...(keys ? { kbd: "K" } : {})} disabled={!can(-1)} onClick={up}>
          Move up
        </Button>
        <span className="kd-sr-only" role="status">
          {said}
        </span>
      </Push>
    </>
  );
}

/** What stands for one repository: its order, or why there is none. */
function Repository(props: {
  coordinator: SessionInfo;
  sessions: readonly SessionSnapshot[];
  source: MoonVaneBridge["landing"];
  landing: Landing | undefined;
  /** None could be read, which the page says. */
  unread: boolean;
  /** Its name, where there are others. */
  name: string | null;
  keys: boolean;
  links: LandingLinks;
}) {
  const { coordinator, sessions, source, landing, unread, name, keys, links } = props;
  const lines = landing ? linesOf(landing, sessions) : [];
  const title = name === null ? "Order" : `Order for ${name}`;
  return (
    <>
      {landing?.problem !== undefined && <Problem title="Couldn't tell how they merge.">{landing.problem}</Problem>}
      {landing && lines.length > 0 ? (
        <Order
          {...{ title, landing, lines, keys, links }}
          {...(name === null && !landing.yours
            ? {}
            : { note: landing.yours ? "your order" : "from the merge forecast" })}
          onPush={(shown, leaves, ready) =>
            source.push(coordinator.id, { ...shownIn(shown, leaves), ...(ready && { ready }) })
          }
          onCommit={(session, files) => source.commit(coordinator.id, session, files)}
          onMove={(session, by) => source.move(coordinator.id, session, by)}
          onLeaveOut={(session, out) => source.leaveOut(coordinator.id, session, out)}
        />
      ) : (
        !unread && <p role="status">Working out the order {name === null ? "" : `for ${name} `}from git.</p>
      )}
    </>
  );
}

export function LandingPage(props: {
  coordinator: SessionInfo;
  sessions: readonly SessionSnapshot[];
  source: MoonVaneBridge["landing"];
  links: LandingLinks;
}) {
  const { coordinator, sessions, source, links } = props;
  const { landings, unread } = useLandings(source, coordinator.id);
  const members = startedBy(sessions, coordinator.id);
  const folders = foldersOf(coordinator);
  // One where no session started has nothing to land, and main has no row for one that waits in the queue.
  const landing = folders.filter((folder) =>
    members.some((s) => s.info.state !== "queued" && startedInOf(s.info, coordinator) === folder),
  );
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Landing" tabIndex={0} data-view-focus>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Landing</h2>
          <p className="kd-surf-meta">
            {folders.length > 1
              ? "Where this work goes out: one order per repository, each sent by itself"
              : "Where this work goes out: the order, the push and the pull requests"}
          </p>
        </header>
        {unread !== null && <Problem title="Couldn't read the order.">{unread}</Problem>}
        {landing.length === 0 && <EmptyState scene="pulls" line="Nothing to land yet. No session has started." />}
        <PerFolder folders={landing}>
          {({ folder, name, keys }) => (
            <Repository
              {...{ coordinator, sessions, source, keys, links }}
              landing={landings.find((l) => l.folder === folder)}
              unread={unread !== null}
              name={folders.length === 1 ? null : name}
            />
          )}
        </PerFolder>
      </div>
    </div>
  );
}
