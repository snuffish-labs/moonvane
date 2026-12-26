// What Bring home asks first (boards CL-home-working, CL-home-asks and CL-home-apart): Claude may still be at work in the
// cloud or asks you something, or your side and the repository's both moved on.

import { useEffect, useRef } from "react";
import type { HomeAnswer, HomeAsk } from "../../main/cloud/cloud-home.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import { cloudEnded } from "../../shared/cards.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { Button } from "../../ui/components/Button.js";
import { useAskKeys } from "../chat/ask-keys.js";
import { typing } from "../keys.js";
import "../session/archive-ask.css";
import { counted } from "../window/sessions.js";

type Words = [strong: string, says: string];

/** What each side has, then what else there is to know, since it asks once. */
function apartWords(session: CloudRow, said: HomeAsk["said"], apart: NonNullable<HomeAsk["apart"]>): Words {
  const host = cloudHost(session.repository);
  // Not brought home before, it is a branch of yours by that name.
  const side = session.home ? "worktree" : "branch";
  const { mine, theirs } = apart;
  const has =
    mine > 0
      ? `The ${side} has ${counted(mine, "commit")} that ${host} lacks, and ${host} has ${theirs} that it lacks.`
      : `The ${side} has changes you haven’t committed, in files that ${host} has changed in ${counted(theirs, "newer commit")}.`;
  const also =
    said === "asks"
      ? " The session here gets Claude’s question, and it leaves Needs you."
      : said === null && !cloudEnded(session)
        ? " Claude may still be at work in the cloud, so stop it on claude.ai first."
        : "";
  return [`Your ${side} and ${host} have both moved on.`, `${has} Both are kept.${also}`];
}

function wordsOf(session: CloudRow, { said, apart }: HomeAsk): Words {
  if (apart) return apartWords(session, said, apart);
  if (said === "asks")
    return [
      "Answer it on this computer?",
      "The session here gets the question, and it leaves Needs you. The one in the cloud goes on waiting.",
    ];
  return [
    "Claude may still be at work in the cloud.",
    "Two sessions on one branch get in each other’s way, so stop it on claude.ai first.",
  ];
}

export function HomeAsks(props: {
  session: CloudRow;
  asks: HomeAsk;
  /** Whether its keys are the window's now. */
  keys: boolean;
  onAnswer: (answer: HomeAnswer) => void;
  onNotNow: () => void;
  /** Opens claude.ai, and leaves the question: once stopped there, the session can come home. */
  onOpen: () => void;
}) {
  const { asks, onAnswer, onNotNow, onOpen } = props;
  const box = useRef<HTMLDivElement>(null);
  const go = () => onAnswer(asks.apart ? "merge" : "go");
  const asItIs = () => onAnswer("as-is");
  // On no button: a held ↵ would press it.
  useEffect(() => {
    const before = document.activeElement;
    if (typing(before)) return;
    box.current?.scrollIntoView({ block: "nearest" });
    box.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  useAskKeys(props.keys, { Enter: go, Escape: onNotNow, ...(asks.apart ? { i: asItIs } : { o: onOpen }) });
  const [strong, says] = wordsOf(props.session, asks);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div className="kd-archive-ask" role="group" aria-label="Bring home" tabIndex={-1} ref={box}>
      <p role="status">
        <strong>{strong}</strong> {says}
      </p>
      <div className="kd-archive-ask-actions">
        <Button variant="primary" kbd="↵" onClick={go}>
          {asks.apart ? "Bring home and merge" : asks.said === "asks" ? "Bring home" : "Bring home anyway"}
        </Button>
        {asks.apart ? (
          <Button variant="secondary" kbd="I" onClick={asItIs}>
            Bring home as it is
          </Button>
        ) : (
          <Button variant="secondary" kbd="O" onClick={onOpen}>
            Open on claude.ai
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onNotNow}>
          Not now
        </Button>
      </div>
    </div>
  );
}
