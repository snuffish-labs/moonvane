// What archiving a session asks while Claude is in a turn in it or what it started works on, under that turn (CT15, boards CO-archive-asks and CO-archive-later).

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

interface ArchiveAskProps {
  /** Archives it later, or with nothing keeps it. */
  onTo: (to?: Archiving) => void;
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
  /** What asks archives it whatever waits; later it goes as on ⌘⌫, which says so first when messages wait. */
  onArchive: () => void;
}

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

function Asks({ onTo, info, busy, queued, agents, keys, onArchive }: ArchiveAskProps) {
  const chips = useKeys();
  const ran = useWaited(info.activeAt);
  const box = useRef<HTMLDivElement>(null);
  const stay = () => onTo();
  // The question goes first, so a second press can't archive it twice.
  const now = () => {
    onTo();
    onArchive();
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
    <div className="kd-archive-ask" role="group" aria-label="Archive while Claude works" tabIndex={-1} ref={box}>
      <p role="status">
        <strong>{who}</strong>{" "}
        {works ? `${stopWords(info, queued, busy ? ran : null)} Archive it anyway?`.trimStart() : "Archive it?"}
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="primary" kbd="↵" onClick={now}>
          {works ? "Stop and archive" : "Archive"}
        </Button>
        {works && (
          <Button variant="secondary" kbd={chips("session.archiveLater")} onClick={later}>
            Archive when {busy ? "its turn ends" : beside === 1 ? "it is done" : "they are done"}
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={stay}>
          Keep it
        </Button>
      </div>
    </div>
  );
}

/** Archives it once its turn is over and what it started is done, unless that ended with something for you. */
function Later({ onTo, info, busy, queued, agents, failed, onArchive }: ArchiveAskProps) {
  const chips = useKeys();
  const { asked, state, stoppedAt } = info;
  const latest = useRef({ onArchive, onTo });
  latest.current = { onArchive, onTo };
  const stopped = state !== "running" || stoppedAt !== undefined;
  const stays = asked !== undefined || failed || stopped;
  const commands = commandsIn(info.background).length;
  const beside = agents + commands;
  const over = !busy && (stopped || (queued === 0 && beside === 0));
  // Set from when one of those is done until Claude starts a turn, in which it reads what that came to.
  const unread = useRef(false);
  const was = useRef({ busy, beside });
  if (busy && !was.current.busy) unread.current = false;
  if (beside < was.current.beside) unread.current = true;
  was.current = { busy, beside };
  useEffect(() => {
    if (!over) return;
    const settle = setTimeout(
      () => {
        latest.current.onTo();
        if (!stays) latest.current.onArchive();
      },
      unread.current && !stopped ? READS_MS : SETTLE_MS,
    );
    return () => clearTimeout(settle);
  }, [over, stays, stopped]);
  const helpers = agents === 1 ? "its subagent is done" : "its subagents are done";
  const after = commands === 0 ? helpers : "what it started is done";
  return (
    <div className="kd-archive-ask" role="status">
      <p>
        <strong>Archived when {busy || beside === 0 ? "this turn ends" : after}.</strong> Claude goes on until then. If
        it asks you something, the session stays open.
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="secondary" kbd={chips("session.archive")} onClick={onArchive}>
          Archive now
        </Button>
        <Button variant="quiet" onClick={() => onTo()}>
          Don't archive
        </Button>
      </div>
    </div>
  );
}

/** What the chat of a session says of archiving it. */
export const ArchiveAsk = ({ what, ...props }: ArchiveAskProps & { what: Archiving }) =>
  what === "asks" ? <Asks {...props} /> : <Later {...props} />;
