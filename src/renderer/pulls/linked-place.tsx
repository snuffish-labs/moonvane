// The one comment or file of a pull request that a written link is to (issue 2055): what the panel says of it, and how
// the review goes on to it. Following the link opens nothing.

import type { InboxPull, PullThread, PushRange } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import type { LinkPlace } from "../window/came-from.js";
import type { Asked } from "./asked.js";
import { onGitHub } from "./host.js";
import { shortName } from "./next.js";
import { asksYou, isOpen, isTalk } from "./open-threads.js";
import type { OpenAt } from "./place.js";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What the picked pull request's link is to, and what ↵ does while the panel says so. */
export type LinkedTo = { says: ReactNode; label: string; onGo: () => void };

/**
 * The thread a link is to. One on GitHub can be to a reply, whose number is no thread's; in Azure DevOps a comment's
 * number is only its place in its thread.
 */
export const threadWith = (pull: Pick<InboxPull, "repositoryId">, threads: readonly PullThread[], id: number) =>
  threads.find((t) => t.id === id) ??
  (onGitHub(pull) ? threads.find((t) => t.comments.some((c) => c.id === id)) : undefined);

/** "Mira's comment on PaymentRetryWorker.ts:41"; only "a comment" while its thread isn't known. */
function saysOf(place: LinkPlace, thread: PullThread | undefined, me: string): ReactNode {
  if ("path" in place) return <b>{nameOf(place.path)}</b>;
  // Any other than the thread's own number is a reply's.
  const said = thread?.id === place.thread ? thread.comments[0] : thread?.comments.find((c) => c.id === place.thread);
  if (!thread || !said) return "a comment";
  const { path, line } = thread;
  return (
    <>
      <b>{said.authorId === me ? "your comment" : `${shortName(said.author)}'s comment`}</b> on{" "}
      {path === null ? "the pull request" : `${nameOf(path)}${line ? `:${line}` : ""}`}
    </>
  );
}

/** Your own opens as ↵ on it does, unless the comment is one its author view has no card for. */
function openAt(pull: InboxPull, place: LinkPlace, thread: PullThread | undefined): OpenAt {
  const hasCard = (t: PullThread) => isTalk(t) || (isOpen(t) && asksYou(pull, t));
  const asReviewer = pull.group !== "yours" || (thread !== undefined && !hasCard(thread));
  return { asReviewer, thread: !asReviewer && "thread" in place ? (thread?.id ?? place.thread) : null, place };
}

/** What the link is to in `pull`, whose comments it reads to say whose; null without either. */
export function useLinkedTo(
  pull: InboxPull | null | undefined,
  place: LinkPlace | null,
  threads: (pull: InboxPull) => Promise<PullThread[]>,
  onOpen: (pull: InboxPull, at: OpenAt) => void,
): LinkedTo | null {
  const [read, setRead] = useState<{ of: LinkPlace; thread: PullThread | undefined } | null>(null);
  const known = Boolean(pull);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a link followed is a new `place`; each sync brings a new `pull`.
  useEffect(() => {
    if (!pull || !place || !("thread" in place)) return;
    let current = true;
    threads(pull).then(
      (all) => current && setRead({ of: place, thread: threadWith(pull, all, place.thread) }),
      // It stays "a comment": the review reads them again, and says why it can't.
      () => current && setRead(null),
    );
    return () => {
      current = false;
    };
  }, [place, known]);
  if (!pull || !place) return null;
  const thread = read?.of === place ? read.thread : undefined;
  return {
    says: saysOf(place, thread, pull.me),
    label: "thread" in place ? "Go on to the comment" : "Go on to the file",
    onGo: () => onOpen(pull, openAt(pull, place, thread)),
  };
}

/** Under the title of the pull request a link picked: what the link is to, and the way on to it. */
export const LinkedBox = ({ says, label, onGo }: LinkedTo) => (
  <div className="kd-pull-linked">
    <p>The link is to {says}</p>
    <Button variant="primary" kbd="↵" onClick={onGo}>
      {label}
    </Button>
  </div>
);

const NO_COMMENT = "Couldn't find the comment the link is to. It may have been deleted.";
export const noFile = (path: string, why: string) => `Couldn't open ${path} in Files: ${why}.`;

/** Says so on your own pull request when none of its `cards` is of the comment a link is to. */
export function NoCard(props: {
  pull: InboxPull;
  place: LinkPlace | undefined;
  threads: readonly PullThread[];
  cards: PullThread[];
}) {
  // As it opens: the card of one you resolve here goes too.
  const [says] = useState(() => {
    const { pull, place } = props;
    if (!place || !("thread" in place)) return null;
    const has = (all: readonly PullThread[]) => threadWith(pull, all, place.thread) !== undefined;
    if (has(props.cards)) return null;
    return has(props.threads)
      ? "The comment the link is to isn't here: it is settled, or your own. Threads in the review has it."
      : NO_COMMENT;
  });
  return (
    says && (
      <p className="kd-yours-lede" role="alert">
        {says}
      </p>
    )
  );
}

/** The file a link to your own is to, until Files is at it, and the tab it opens on: Files for one, else what fits. */
export function useLedToFile(place: LinkPlace | undefined) {
  const [ledTo, setLedTo] = useState(() => (place && "path" in place ? place.path : null));
  return { first: ledTo === null ? null : ("files" as const), led: { ledTo, onLed: () => setLedTo(null) } };
}

type Read = { state: "loading" | "error" | "ready"; stale: boolean };

/**
 * Goes on to the place a review was asked for, once. Answers what it waits for, in words; null when it waits for
 * nothing. What couldn't be read, the review says itself.
 */
export function useGoesOn(props: {
  asked: Asked | null;
  /** The boxes a comment is being written in, null when closed: going elsewhere would take them away. */
  boxes: readonly unknown[];
  threads: Read & { has: (thread: number) => boolean; readAgain: () => void };
  onThread: (thread: number) => void;
  files: Read & { range: PushRange | null };
  /** Has Files show every change, as it may leave out the file's. */
  onEveryChange: () => void;
  /** Throws why Files has no such file. */
  onFile: (path: string) => void;
  onError: (why: string) => void;
}): string | null {
  const { asked, threads, files } = props;
  const writing = props.boxes.some((b) => b !== null);
  const place = asked && "place" in asked ? asked.place : null;
  const [done, setDone] = useState<LinkPlace | null>(null);
  const met = useRef<LinkPlace | null>(null);
  const toThread = (thread: number) => {
    const first = met.current !== place;
    met.current = place;
    // One written since the last read isn't in it, and a read that failed may work now.
    if (first && threads.state !== "loading" && !threads.has(thread)) return threads.readAgain();
    if (threads.state === "loading" || threads.stale) return;
    setDone(place);
    props.onThread(thread);
    if (threads.state === "ready" && !threads.has(thread)) props.onError(NO_COMMENT);
  };
  const toFile = (path: string) => {
    if (files.range !== null) return props.onEveryChange();
    if (files.state === "loading" || files.stale) return;
    setDone(place);
    props.onEveryChange();
    if (files.state === "error") return;
    try {
      props.onFile(path);
    } catch (err) {
      props.onError(noFile(path, errorText(err)));
    }
  };
  useEffect(() => {
    if (place === null || done === place || writing) return;
    if ("thread" in place) toThread(place.thread);
    else toFile(place.path);
  });
  if (place === null || done === place) return null;
  const what = "thread" in place ? "comment" : "file";
  return writing
    ? `The ${what} the link is to shows once you are done with your comment.`
    : `Looking for the ${what} the link is to…`;
}
