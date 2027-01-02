// The talk with Claude under the bench (board LB-make-view): the same one as in the draft's session, with what was said
// last, what waits for your answer, and the box to ask in.

import type { ProviderId } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type Ref, useSyncExternalStore } from "react";
import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { CardView } from "../../chat/Cards.js";
import { ReplyMarkdown } from "../../chat/Markdown.js";
import { saidBy } from "../../chat/said.js";
import { parseSurfaceChatMessage, textOf } from "../../chat/UserMessage.js";
import { closesWithWords } from "../../chat/waiting.js";
import { modKey } from "../../keys.js";
import { providerName } from "../../parts/provider-badge.js";
import type { SessionClient } from "../../session/session-client.js";
import type { SessionSnapshot } from "../../session/session-views.js";

/** The draft's session, while it is open. */
export type Maker = { snap: SessionSnapshot; client: SessionClient };

const NO_SUB = () => () => undefined;

const wordsOf = (m: UIMessage): string => {
  const text = textOf(m);
  return (m.role === "user" ? parseSurfaceChatMessage(text)?.words : undefined) ?? text;
};
const lastOf = (messages: readonly UIMessage[], role: UIMessage["role"]): UIMessage | undefined =>
  // What MoonVane tells the session stands there as a message of yours would.
  messages.findLast((m) => m.role === role && !saidBy(m) && wordsOf(m).trim() !== "");

/** What you and the session's provider said last, and the card it waits on. */
function Said({ maker, asked, mac, onSession }: { maker: Maker; asked: string; mac: boolean; onSession: () => void }) {
  const { client, snap } = maker;
  const { messages, state } = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const who = providerName(state.provider ?? snap.info.provider);
  const you = lastOf(messages, "user");
  const reply = lastOf(messages, "assistant");
  // What the provider said before you last asked is no answer to it.
  const answers = reply && (!you || messages.indexOf(reply) > messages.indexOf(you)) ? reply : undefined;
  const card = state.cards[0];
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
      {state.error && (
        <p className="kd-library-error" role="alert">
          {state.error}
        </p>
      )}
      {card && (
        <div className="kd-band">
          <CardView
            key={card.id}
            card={card}
            mac={mac}
            band={{ time: "", more: state.cards.length - 1, who }}
            keys={card.kind === "question" || card.kind === "proposal"}
            allowKey={card.kind === "approval"}
            closes={closesWithWords(card)}
            answer={(id, answer) => client.send({ type: "answer", id, answer })}
            onHandOff={onSession}
          />
        </div>
      )}
      {!card && state.waitingSurfaces > 0 && (
        <p className="kd-make-said">
          {who} asks you something in a surface of its own. Show this as a session to answer.
        </p>
      )}
      <span className="kd-sr-only" role="status">
        {who}: {snap.status}
      </span>
    </>
  );
}

export function Talk(props: {
  maker: Maker | null;
  /** Provider name to show before the draft's session opens; defaults to Claude. */
  provider?: ProviderId | undefined;
  /** What the draft began with, which is all that is said before its session is open. */
  asked: string;
  box: Ref<HTMLTextAreaElement>;
  words: string;
  onWords: (words: string) => void;
  /** It is about a template you have: Ask is then second to Save, and the box asks for a change. */
  changes: boolean;
  /** Messages that stand ready to be asked: to fix the line with a mistake. */
  offers: readonly { label: string; message: string }[];
  onAsk: (message: string) => void;
  /** No talk began yet: Ask begins it with what you asked for, also with nothing in the box. */
  begins: boolean;
  /** The message is on its way, or why it didn't go. */
  asking: boolean;
  error: string | null;
  mac: boolean;
  onSession: () => void;
}) {
  const { maker, provider, asked, box, words, onWords, changes, offers, onAsk, begins, asking, error, mac, onSession } =
    props;
  const who = providerName(maker?.snap.info.provider ?? provider);
  const openCard = useSyncExternalStore(maker ? maker.client.subscribe : NO_SUB, () =>
    maker ? maker.client.getSnapshot().state.cards.length > 0 : false,
  );
  const says = changes ? "Say what to change" : "Say what it should show, or what to change";
  return (
    <section className="kd-make-talk" aria-label={who}>
      <header className="kd-make-talk-head">
        <h3>
          {who}
          {maker && " · the same talk as in the session"}
        </h3>
        {maker && (
          <span className="kd-make-talk-status">
            <StatusRing state={maker.snap.ring} size={12} />
            {maker.snap.status}
          </span>
        )}
      </header>
      {maker ? (
        <Said {...{ maker, asked, mac, onSession }} />
      ) : (
        asked.trim() !== "" && (
          <p className="kd-make-said">
            <strong>You</strong> {asked}
          </p>
        )
      )}
      <textarea
        ref={box}
        className="kd-make-box"
        rows={2}
        aria-label={says}
        placeholder={says}
        value={words}
        onChange={(e) => onWords(e.target.value)}
      />
      {error && (
        <p className="kd-library-error" role="alert">
          {error}
        </p>
      )}
      <div className="kd-library-actions">
        {offers.map(({ label, message }) => (
          <Button key={label} variant="secondary" disabled={asking} onClick={() => onAsk(message)}>
            {label}
          </Button>
        ))}
        <span className="kd-library-actions-gap" />
        <Button
          variant={changes ? "secondary" : "primary"}
          {...(!openCard ? { kbd: modKey(mac, "↵") } : {})}
          disabled={asking || (words.trim() === "" && !begins)}
          onClick={() => onAsk(words)}
        >
          Ask
        </Button>
      </div>
    </section>
  );
}
