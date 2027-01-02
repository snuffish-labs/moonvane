// The talk under the bench (board LB-make-view, issue 3054 Direction A): the same talk as in the draft's session,
// with what was said last (unclamped), regular-session WaitingBand / AskedBand, and Composer.

import type { Card, ImageInput, ProviderId, SlashCommandInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { asksYou } from "../../../shared/cards.js";
import { shortName } from "../../../shared/session-name.js";
import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { bridge } from "../../bridge.js";
import { AskedBand } from "../../chat/AskedBand.js";
import type { Waits } from "../../chat/ChatColumn.js";
import { Composer } from "../../chat/Composer.js";
import { withFiles } from "../../chat/files.js";
import { useAttachments } from "../../chat/images.js";
import { ReplyMarkdown } from "../../chat/Markdown.js";
import { gistOf } from "../../chat/notes.js";
import { saidBy } from "../../chat/said.js";
import { changedPaths } from "../../chat/turn-steps.js";
import { parseSurfaceChatMessage, textOf } from "../../chat/UserMessage.js";
import { answerOf } from "../../chat/use-file-names.js";
import { useFiles } from "../../chat/use-files.js";
import { WaitingBand } from "../../chat/WaitingBand.js";
import { closesWithWords, isCommand } from "../../chat/waiting.js";
import { providerName } from "../../parts/provider-badge.js";
import { questionOf } from "../../review/question.js";
import type { SessionClient, SessionClientSnapshot } from "../../session/session-client.js";
import type { SessionSnapshot } from "../../session/session-views.js";
import { waitsOf } from "../../session/waits-of.js";
import { nameOf } from "../../window/sessions.js";

/** The draft's session, while it is open. */
export type Maker = { snap: SessionSnapshot; client: SessionClient };

/** Extra options carried when the composer sends a message. */
export type AskOptions = { typed?: string; images?: ImageInput[]; instead?: boolean };

const NO_SUB = () => () => undefined;
const NO_WAITS: Waits = { since: new Map(), held: new Map() };
const NO_COMMANDS: readonly SlashCommandInfo[] = [];
const NO_WAITING: readonly string[] = [];

const SEND_INSTEAD = (
  <span>
    Send <span className="kd-composer-instead">instead</span>
  </span>
);

const pathOnDisk = (file: File) => bridge().filePath(file);

const wordsOf = (m: UIMessage): string => {
  const text = textOf(m);
  return (m.role === "user" ? parseSurfaceChatMessage(text)?.words : undefined) ?? text;
};

const lastOf = (messages: readonly UIMessage[], role: UIMessage["role"]): UIMessage | undefined =>
  // What MoonVane tells the session stands there as a message of yours would.
  messages.findLast((m) => m.role === role && !saidBy(m) && wordsOf(m).trim() !== "");

function userHistory(messages: readonly UIMessage[]): string[] {
  return messages.flatMap((m) => {
    if (m.role !== "user" || saidBy(m)) return [];
    const text = textOf(m).trim();
    if (!text || parseSurfaceChatMessage(text) !== null || questionOf(text).about !== null) return [];
    return [text];
  });
}

function useTalkWaits(id: string | null): Waits {
  const [waits, setWaits] = useState(NO_WAITS);
  useEffect(() => {
    if (!id || typeof bridge()?.needsYou?.onQueue !== "function") {
      setWaits(NO_WAITS);
      return;
    }
    return waitsOf(id)((since, held) => setWaits({ since, held }));
  }, [id]);
  return waits;
}

const isOneLine = (card: Card | undefined): boolean =>
  card !== undefined && card.kind !== "proposal" && !(card.kind === "question" && card.coordinator);

function queueWaitsOf(snap: SessionClientSnapshot | null): "answer" | "start" | undefined {
  if (!snap) return undefined;
  if (snap.state.cards.some((c) => c.kind === "trust")) return "answer";
  return !snap.state.started && !snap.state.busy ? "start" : undefined;
}

function uniqueErrors(...items: readonly (string | null | undefined)[]): string[] {
  return [...new Set(items.filter((e): e is string => Boolean(e)))];
}

function useSessionReadFiles(cwd: string | null, messages: readonly UIMessage[]) {
  const latest = useRef(messages);
  latest.current = messages;
  return useMemo(() => {
    if (!cwd || typeof bridge()?.filesAt !== "function") return undefined;
    return async () => answerOf(await bridge().filesAt(cwd), cwd, changedPaths(latest.current));
  }, [cwd]);
}

function TalkHeader(props: { maker: Maker | null; who: string; working: boolean }) {
  const { maker, who, working } = props;
  return (
    <header className="kd-make-talk-head">
      <h3>
        {who}
        {maker && " · the same talk as in the session"}
      </h3>
      {maker && (
        <div className="kd-make-talk-meta">
          <span className="kd-make-talk-status">
            <StatusRing state={maker.snap.ring} size={12} />
            {maker.snap.status}
          </span>
          {working && (
            <Button variant="secondary" kbd="Esc" onClick={() => maker.client.send({ type: "interrupt" })}>
              Stop
            </Button>
          )}
        </div>
      )}
    </header>
  );
}

/** What you and the session's provider said last, unclamped. */
function Said(props: { snap: SessionClientSnapshot; status: string; who: string; asked: string; hasCard: boolean }) {
  const { snap, status, who, asked, hasCard } = props;
  const { messages, state } = snap;
  const you = lastOf(messages, "user");
  const reply = lastOf(messages, "assistant");
  // What the provider said before you last asked is no answer to it.
  const answers = reply && (!you || messages.indexOf(reply) > messages.indexOf(you)) ? reply : undefined;
  return (
    <>
      <p className="kd-make-said">
        <strong>You</strong> {you ? wordsOf(you) : asked}
      </p>
      {answers && (
        <div className="kd-make-said">
          <strong>{who}</strong> <ReplyMarkdown source={wordsOf(answers)} />
        </div>
      )}
      {!hasCard && state.waitingSurfaces > 0 && (
        <p className="kd-make-said">
          {who} asks you something in a surface of its own. Show this as a session to answer.
        </p>
      )}
      <span className="kd-sr-only" role="status">
        {who}: {status}
      </span>
    </>
  );
}

/** Regular-session WaitingBand + AskedBand inside Talk. */
function TalkBand(props: {
  maker: Maker;
  snap: SessionClientSnapshot;
  waits: Waits;
  who: string;
  words: string;
  asking: boolean;
  hasErrors: boolean;
  mac: boolean;
  onAsk: (message: string) => Promise<boolean>;
  onSession: () => void;
}) {
  const { maker, snap, waits, who, words, asking, hasErrors, mac, onAsk, onSession } = props;
  const { cards, commands } = snap.state;
  const [oldest] = cards;
  const since = oldest && waits.since.get(oldest.id);
  const held = (oldest && waits.held.get(oldest.id)) ?? null;
  const askingYou = asksYou(maker.snap.info) ? maker.snap.info : null;
  return (
    <WaitingBand
      cards={cards}
      since={since}
      who={who}
      keys
      questionKeys
      mac={mac}
      held={held}
      command={isCommand(words, commands)}
      answer={(id, answer) => maker.client.send({ type: "answer", id, answer })}
      onHandOff={() => onSession()}
      childId={askingYou ? `asked ${askingYou.asked.at} ${askingYou.asked.question}` : ""}
    >
      {askingYou ? (
        <AskedBand
          asked={{ ...askingYou.asked, name: shortName(nameOf(askingYou)), answers: askingYou.asked.answers ?? [] }}
          disabled={askingYou.state !== "running" || asking}
          failed={hasErrors}
          onAnswer={(answer) => void onAsk(answer)}
        />
      ) : null}
    </WaitingBand>
  );
}

function useLiveTalk(maker: Maker | null) {
  const snap = useSyncExternalStore(maker ? maker.client.subscribe : NO_SUB, () =>
    maker ? maker.client.getSnapshot() : null,
  );
  const surfaces = maker?.client.surfaces;
  const waitingSurfaces = useSyncExternalStore(surfaces ? surfaces.subscribe : NO_SUB, () =>
    surfaces ? surfaces.getSnapshot().waiting : NO_WAITING,
  );
  const waits = useTalkWaits(maker?.snap.info.id ?? null);
  return { snap, waitingSurfaces, waits };
}

function TalkOffers(props: {
  offers: readonly { label: string; message: string }[];
  asking: boolean;
  onAsk: (message: string) => Promise<boolean>;
}) {
  const { offers, asking, onAsk } = props;
  if (offers.length === 0) return null;
  return (
    <div className="kd-make-offers">
      {offers.map(({ label, message }) => (
        <Button key={label} variant="secondary" disabled={asking} onClick={() => void onAsk(message)}>
          {label}
        </Button>
      ))}
    </div>
  );
}

function talkState(
  maker: Maker | null,
  snap: SessionClientSnapshot | null,
  waits: Waits,
  waitingSurfaces: readonly string[],
  provider: ProviderId | undefined,
  folder: string | null | undefined,
  words: string,
) {
  const resolvedProvider = snap?.state.provider ?? maker?.snap.info.provider ?? provider;
  const cards = snap?.state.cards ?? [];
  const [oldest] = cards;
  const commands = snap?.state.commands ?? NO_COMMANDS;
  const busy = Boolean(snap?.state.busy);
  const working = busy && cards.length === 0 && (snap?.state.waitingSurfaces ?? 0) === 0;
  const canClose =
    !(oldest && waits.held.has(oldest.id)) && !isCommand(words, commands) && closesWithWords(oldest, waitingSurfaces);
  const cwd = snap?.state.context?.cwd ?? maker?.snap.info.cwd ?? folder ?? null;
  return { resolvedProvider, who: providerName(resolvedProvider), oldest, commands, busy, working, canClose, cwd };
}

export function Talk(props: {
  maker: Maker | null;
  /** Provider name to show before the draft's session opens; defaults to Claude. */
  provider?: ProviderId | undefined;
  /** Folder the talk works in, for `@` file lookups in the composer. */
  folder?: string | null | undefined;
  /** What the draft began with, which is all that is said before its session is open. */
  asked: string;
  /** Bumped when the composer should take focus with the caret at the end. */
  focusSignal: number;
  words: string;
  onWords: (words: string) => void;
  /** It is about a template you have: Send is secondary to Save, and the box asks for a change. */
  changes: boolean;
  /** Messages that stand ready to be asked: to fix the line with a mistake. */
  offers: readonly { label: string; message: string }[];
  onAsk: (message: string, options?: AskOptions) => Promise<boolean>;
  /** No talk began yet: Send begins it with what you asked for, also with nothing in the box. */
  begins: boolean;
  /** The message is on its way, or why it didn't go. */
  asking: boolean;
  error: string | null;
  mac: boolean;
  onSession: () => void;
}) {
  const { maker, provider, folder, asked, focusSignal, words, onWords, changes, offers, onAsk, begins, asking } = props;
  const { error, mac, onSession } = props;
  const { snap, waitingSurfaces, waits } = useLiveTalk(maker);
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachments = useAttachments(setAttachError);
  const files = useFiles({ draft: words, setDraft: onWords }, pathOnDisk);

  const { resolvedProvider, who, oldest, commands, busy, working, canClose, cwd } = talkState(
    maker,
    snap,
    waits,
    waitingSurfaces,
    provider,
    folder,
    words,
  );
  const readFiles = useSessionReadFiles(cwd, snap?.messages ?? []);
  const history = useMemo(() => (snap ? userHistory(snap.messages) : []), [snap]);
  const errors = uniqueErrors(error, snap?.state.error, attachError);
  const queued = (snap?.queue ?? []).map((q) => ({ id: q.id, text: gistOf(q.text), held: q.held }));
  const says = changes ? "Say what to change" : "Say what it should show, or what to change";

  const send = (text: string) => {
    setAttachError(null);
    const taken = attachments.take();
    const images = taken.map(({ mimeType, data }) => ({ mimeType, data }));
    const full = withFiles(text, files.take());
    void onAsk(full, { typed: text, images, instead: canClose }).then((ok) => {
      if (!ok && taken.length > 0) attachments.restore(images);
    });
  };

  return (
    <section className="kd-make-talk" aria-label={who}>
      <TalkHeader maker={maker} who={who} working={working} />
      {maker && snap ? (
        <>
          <Said snap={snap} status={maker.snap.status} who={who} asked={asked} hasCard={Boolean(oldest)} />
          <TalkBand
            {...{ maker, snap, waits, who, words, asking, mac, onAsk, onSession }}
            hasErrors={errors.length > 0}
          />
        </>
      ) : (
        asked.trim() !== "" && (
          <p className="kd-make-said">
            <strong>You</strong> {asked}
          </p>
        )
      )}
      <TalkOffers offers={offers} asking={asking} onAsk={onAsk} />
      <Composer
        provider={resolvedProvider}
        value={words}
        onChange={onWords}
        onSend={send}
        onEscape={() => {
          if (!maker || !busy) return false;
          maker.client.send({ type: "interrupt" });
          return true;
        }}
        disabled={asking}
        placeholder={says}
        send={canClose ? SEND_INSTEAD : "Send"}
        sendVariant={changes || oldest ? "secondary" : "primary"}
        canSendEmpty={begins}
        hint={canClose && !oldest ? "Send closes the surface without an answer." : undefined}
        oneLine={isOneLine(oldest)}
        errors={errors}
        queued={queued}
        queueWaits={queueWaitsOf(snap)}
        onSendNow={maker && snap?.state.started ? (id) => maker.client.sendQueuedNow(id) : null}
        onDelete={(id) => maker?.client.deleteQueued(id)}
        commands={commands}
        history={history}
        attachments={attachments.attachments}
        onAttach={attachments.attach}
        onRemoveAttachment={attachments.remove}
        onReplaceAttachment={attachments.replace}
        files={files}
        readFiles={readFiles}
        focusSignal={focusSignal}
        viewFocus={false}
        mac={mac}
      />
    </section>
  );
}
