// What archiving a session, or going on with it in a terminal, asks while Claude is in a turn in it or what it started
// works on, under that turn (CT15, boards CO-archive-asks, CO-archive-later, CO-cli-asks and CO-cli-later).

import { useEffect, useRef } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { commandsIn } from "../../shared/still-runs.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { useAskKeys } from "../chat/ask-keys.js";
import { useWaited } from "../chat/WaitingBand.js";
import { typing } from "../keys.js";
import { counted } from "../window/sessions.js";
import type { Archiving } from "./session-views.js";
import "./archive-ask.css";

/** Main hears what a turn asks at its end just after the chat hears that it ended. */
const SETTLE_MS = 1000;
/** Claude reads what a subagent or a command came to in a turn of its own, which shows only with the first word of its answer. */
const READS_MS = 15_000;

/** The words of each way out of a session: archived, stopped on your own server, or on in a terminal with the command copied. */
const WORDS = {
  archive: {
    label: "Archive while Claude works",
    anyway: "Archive it anyway?",
    over: "Archive it?",
    stop: "Stop and archive",
    go: "Archive",
    later: "Archive when",
    stay: "Keep it",
    waits: "Archived when",
    rest: "",
    now: "Archive now",
    not: "Don't archive",
    key: "session.archive",
  },
  server: {
    label: "Stop while Claude works",
    anyway: "Stop it anyway?",
    over: "Stop it?",
    stop: "Stop it now",
    go: "Stop",
    later: "Stop when",
    stay: "Keep it",
    waits: "Stops when",
    rest: "",
    now: "Stop now",
    not: "Don't stop",
    key: "session.archive",
  },
  terminal: {
    label: "Back to CLI while Claude works",
    anyway: "Go on in a terminal anyway?",
    over: "Go on in a terminal?",
    stop: "Stop and copy the command",
    go: "Copy the command",
    later: "Copy it when",
    stay: "Stay here",
    waits: "Goes to a terminal when",
    rest: "The command is copied then, or once this window has the focus again. ",
    now: "Copy it now",
    not: "Stay here",
    key: "session.terminal",
  },
  home: {
    label: "Bring home while Claude works",
    anyway: "Bring it home anyway? Claude goes on here.",
    over: "Bring it home?",
    stop: "Stop and bring home",
    go: "Bring home",
    later: "Bring home when",
    stay: "Leave it there",
    waits: "Comes home when",
    rest: "",
    now: "Bring home now",
    not: "Leave it there",
    key: null,
  },
} as const;

interface ArchiveAskProps {
  /** Goes later, or with nothing stays. */
  onTo: (when?: "later") => void;
  /** Where the session goes. */
  to: Archiving["to"];
  info: SessionInfo;
  /** Claude is in a turn. */
  busy: boolean;
  /** How many messages wait for Claude in the box. */
  queued: number;
  /** How many subagents still work, also once the turn is over. */
  agents: number;
  /** Its newest turn ended with an error. */
  failed: boolean;
  keys: boolean;
  /** Archives it, or copies the command and archives it. */
  onGo: () => void;
}

const wordsOf = (to: Archiving["to"], { server }: SessionInfo) => WORDS[to === "archive" && server ? "server" : to];

/** What is lost or left when it stops now; `ran` is how long its turn has run, null once it is over. */
function stopWords({ workLeft }: SessionInfo, queued: number, ran: string | null): string {
  const files = workLeft?.files ?? 0;
  const turn = ran === "" ? "Its turn has just begun" : `Its turn has run for ${ran}`;
  const open = files === 0 ? "" : `${counted(files, "file")} ${files === 1 ? "is" : "are"} not committed`;
  const said = [ran !== null && turn, open].filter(Boolean).join(", and ");
  const waits =
    queued === 0
      ? ""
      : `${counted(queued, "message")} that ${queued === 1 ? "waits" : "wait"} for it would be dropped.`;
  return [said && `${said}.`, waits].filter(Boolean).join(" ");
}

function Asks({ onTo, to, info, busy, queued, agents, keys, onGo }: ArchiveAskProps) {
  const chips = useKeys();
  const say = wordsOf(to, info);
  const ran = useWaited(info.activeAt);
  const box = useRef<HTMLDivElement>(null);
  const stay = () => onTo();
  // The question goes first, so a second press can't archive it twice.
  const now = () => {
    onTo();
    onGo();
  };
  const commands = commandsIn(info.background);
  const beside = agents + commands.length;
  const works = busy || beside > 0;
  const later = () => works && onTo("later");
  const helpers = agents === 1 ? "A subagent still works on this." : `${agents} subagents still work on this.`;
  const runs = commands.length === 1 ? "A command it started still runs." : `${commands.length} commands still run.`;
  const after = agents > 0 ? helpers : commands.length > 0 ? runs : "Claude's turn has ended.";
  const who = busy ? "Claude is working on this." : after;
  // On no button: a held ↵ would press it. It is drawn again under each new turn, and you may write by then.
  useEffect(() => {
    const before = document.activeElement;
    if (typing(before)) return;
    const el = box.current;
    el?.scrollIntoView({ block: "nearest" });
    el?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  useAskKeys(keys, { Enter: now, "session.archiveLater": later, Escape: stay });
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div className="kd-archive-ask" role="group" aria-label={say.label} tabIndex={-1} ref={box}>
      <p role="status">
        <strong>{who}</strong>{" "}
        {works ? `${stopWords(info, queued, busy ? ran : null)} ${say.anyway}`.trimStart() : say.over}
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="primary" kbd="↵" onClick={now}>
          {works ? say.stop : say.go}
        </Button>
        {works && (
          <Button variant="secondary" kbd={chips("session.archiveLater")} onClick={later}>
            {say.later} {busy ? "its turn ends" : beside === 1 ? "it is done" : "they are done"}
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={stay}>
          {say.stay}
        </Button>
      </div>
    </div>
  );
}

/** Goes once its turn is over and what it started is done, unless that ended with something for you. */
function Later({ onTo, to, info, busy, queued, agents, failed, onGo }: ArchiveAskProps) {
  const chips = useKeys();
  const say = wordsOf(to, info);
  const { asked, state, stoppedAt } = info;
  const latest = useRef({ onGo, onTo });
  latest.current = { onGo, onTo };
  const stopped = state !== "running" || stoppedAt !== undefined;
  const stays = asked !== undefined || failed || stopped;
  const commands = commandsIn(info.background).length;
  const beside = agents + commands;
  // Nothing says how it goes on your server while that can't be reached, and nothing could stop it.
  const lost = info.server?.lostAt !== undefined;
  const over = !lost && !busy && (stopped || (queued === 0 && beside === 0));
  // Set from when one of those is done until Claude starts a turn, in which it reads what that came to.
  const unread = useRef(false);
  const was = useRef({ busy, beside });
  if (busy && !was.current.busy) unread.current = false;
  if (beside < was.current.beside) unread.current = true;
  was.current = { busy, beside };
  useEffect(() => {
    if (!over) return;
    const go = () => {
      latest.current.onTo();
      if (!stays) latest.current.onGo();
    };
    const settle = setTimeout(
      () => {
        // A window without the focus may not write to the clipboard.
        if (to === "terminal" && !stays && !document.hasFocus()) window.addEventListener("focus", go, { once: true });
        else go();
      },
      unread.current && !stopped ? READS_MS : SETTLE_MS,
    );
    return () => {
      clearTimeout(settle);
      window.removeEventListener("focus", go);
    };
  }, [over, stays, stopped, to]);
  const helpers = agents === 1 ? "its subagent is done" : "its subagents are done";
  const after = commands === 0 ? helpers : "what it started is done";
  return (
    <div className="kd-archive-ask" role="status">
      <p>
        <strong>
          {say.waits} {busy || beside === 0 ? "this turn ends" : after}.
        </strong>{" "}
        Claude goes on until then. {say.rest}If it asks you something, the session stays open.
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="secondary" {...(say.key && { kbd: chips(say.key) })} onClick={onGo}>
          {say.now}
        </Button>
        <Button variant="quiet" onClick={() => onTo()}>
          {say.not}
        </Button>
      </div>
    </div>
  );
}

/** What the chat of a session says of archiving it, or of going on with it in a terminal. */
export const ArchiveAsk = ({ when, ...props }: ArchiveAskProps & Archiving) =>
  when === "asks" ? <Asks {...props} /> : <Later {...props} />;
