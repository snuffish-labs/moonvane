// What an earlier ask says beside the list (board NY-earlier): what came of it, and what was said around it. It loads with
// the first one you open.

import type { AskAround, PreviewLine } from "@moonvane/core/protocol";
import { type ReactNode, useEffect, useState } from "react";
import type { Outcome, PastAsk } from "../../shared/cards.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { writerName } from "../chat/said.js";
import { UserText } from "../chat/UserText.js";
import { ageOf, clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { shortPath } from "../window/sessions.js";
import { pastTitle, type ReadAround } from "./Past.js";

/** How it left, over what was said with it; `mine` when that was your answer. */
const LEFT: Record<Outcome, { words: string; mine: boolean }> = {
  answered: { words: "You answered", mine: true },
  approved: { words: "You approved it", mine: true },
  denied: { words: "You denied it", mine: true },
  dismissed: { words: "Dismissed", mine: false },
  expired: { words: "Expired", mine: false },
};

/** What was said around an earlier ask (board NY-earlier): who wrote each, over what they wrote. */
const Said = ({ lines }: { lines: readonly PreviewLine[] }) => (
  <ul className="kd-needs-said-around">
    {lines.map((line, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines have no id, and are read once.
      <li key={i} className="kd-needs-words">
        <span className="kd-needs-kind" data-tone="quiet">
          {line.by ? writerName(line.by) : line.role === "user" ? "You" : "Claude"}
        </span>
        {line.role === "assistant" ? (
          <CommentMarkdown source={line.text} />
        ) : (
          <div className="kd-needs-typed">
            <UserText text={line.text} />
          </div>
        )}
      </li>
    ))}
  </ul>
);

/** How long it must stand open before the conversation is read, so that J and K don't read every one. */
const SETTLE_MS = 250;

/** What was said around `ask`, once it has stood open for a moment; null while it is read. */
function useAround({ claudeSession, since, at }: PastAsk, read: ReadAround): AskAround | { error: string } | null {
  const [found, setFound] = useState<AskAround | { error: string } | null>(null);
  useEffect(() => {
    if (claudeSession === null) return;
    let current = true;
    const keep = (it: AskAround | { error: string }) => current && setFound(it);
    const settled = setTimeout(
      () =>
        read(claudeSession, since, at).then(keep, (err: unknown) =>
          keep({ error: `Couldn't read the conversation: ${errorText(err)}` }),
        ),
      SETTLE_MS,
    );
    return () => {
      current = false;
      clearTimeout(settled);
    };
  }, [claudeSession, since, at, read]);
  return found;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kd-needs-around" aria-label={title}>
      <h3 className="kd-needs-kind" data-tone="quiet">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Around({ ask, read }: { ask: PastAsk; read: ReadAround }) {
  const found = useAround(ask, read);
  if (ask.claudeSession === null) return null;
  if (!found) return <p className="kd-card-note">Reading the conversation…</p>;
  if ("error" in found)
    return (
      <p className="kd-needs-unread" role="alert">
        {found.error}
      </p>
    );
  return (
    <>
      {found.before.length > 0 && (
        <Part title="Before it">
          <Said lines={found.before} />
        </Part>
      )}
      {found.after.length > 0 && (
        <Part title="After it">
          <Said lines={found.after} />
        </Part>
      )}
    </>
  );
}

/** What it was, what came of it and what was said around it. */
export function PastView({ ask, now, read }: { ask: PastAsk; now: number; read: ReadAround }) {
  const { words, mine } = LEFT[ask.outcome];
  return (
    <div className="kd-needs-entry">
      <p className="kd-needs-card-head">
        <span className="kd-needs-kind" data-tone="quiet">
          {pastTitle(ask)}
        </span>
        <span className="kd-needs-age">{ageOf(Math.max(0, now - ask.at))}</span>
      </p>
      <h2 className="kd-needs-said-to-you">{ask.asked}</h2>
      {ask.command !== undefined && <pre className="kd-card-detail">{ask.command}</pre>}
      <p className="kd-needs-left" data-mine={mine || undefined}>
        {ask.said !== null && <span className="kd-needs-left-how">{words}</span>}
        <strong>{ask.said ?? words}</strong>
      </p>
      <p className="kd-needs-left-when">
        {`asked ${clockTime(ask.since, now)} · ${ask.outcome} ${clockTime(ask.at, now)} · ${shortPath(ask.cwd)}`}
      </p>
      <Around ask={ask} read={read} />
    </div>
  );
}
