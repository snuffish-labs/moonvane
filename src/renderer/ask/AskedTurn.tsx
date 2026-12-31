// A turn of a session's conversation as a review shows it: the question and the lines it is about, and what Claude said.
// Used under those lines and in a pull request's Ask Claude.

import { newsOf } from "@moonvane/azure-devops/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type ComponentType, memo, useContext } from "react";
import { Button } from "../../ui/components/Button.js";
import { AskedPlace } from "../chat/AskedPlace.js";
import { ReplyMarkdown } from "../chat/Markdown.js";
import { stoppedWords } from "../chat/stopped-words.js";
import { type Turn, toolInput, toolResults, toolStatus } from "../chat/turn.js";
import { turnParts } from "../chat/turn-steps.js";
import { parseSurfaceChatMessage, SessionNote, SurfaceTitles } from "../chat/UserMessage.js";
import { questionOf } from "../review/question.js";
import type { SessionState } from "../session/types.js";
import "./ask.css";

export const textOf = (m: UIMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.content] : [])).join("\n");

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What Claude does until it writes: a review session only reads, the others also edit and run commands. */
function doingNow(rest: readonly UIMessage[], reads: "branch" | "code"): string {
  const results = toolResults(rest);
  const calls = rest.flatMap((m) => m.parts.filter((p) => p.type === "tool-call"));
  const call = calls.findLast((c) => toolStatus(c, results, true) === "running");
  const { file_path, pattern } = call ? toolInput(call) : {};
  if (call?.name === "Read" && text(file_path)) return `Claude is reading ${nameOf(text(file_path))}.`;
  if (call && text(pattern)) return `Claude is searching for ${text(pattern)}.`;
  if (call && !["Read", "Grep", "Glob"].includes(call.name)) return `Claude is working on the ${reads}.`;
  return `Claude is reading the ${reads}.`;
}

/** What the session was told of its pull request, such as a push that came and Claude's read of it. */
function News({ title, said }: NonNullable<ReturnType<typeof newsOf>>) {
  return (
    <>
      <p className="kd-ask-question">{title}</p>
      <ReplyMarkdown source={said} />
    </>
  );
}

/** The session can ask you something, which its chat shows. */
export const Waits = ({ state }: { state: Pick<SessionState, "cards" | "waitingSurfaces"> }) =>
  (state.cards.length > 0 || state.waitingSurfaces > 0) && (
    <p className="kd-ask-note">Claude waits for your answer in the session.</p>
  );

/** What stands as a message of yours: a question, a reply to a surface, or news of the pull request. */
function Asked({ message, here }: { message: UIMessage; here: boolean }) {
  const title = useContext(SurfaceTitles).get(message.id);
  const news = newsOf(textOf(message));
  if (news) return <News {...news} />;
  const reply = parseSurfaceChatMessage(textOf(message));
  if (reply) return <News title={`Your ${reply.kind} on ${title ?? reply.surfaceId}`} said={reply.words} />;
  return <Question message={message} here={here} />;
}

/** One question, under the lines it is about. */
function Question({ message, here }: { message: UIMessage; here: boolean }) {
  const { about, question } = questionOf(textOf(message));
  return (
    <div className="kd-ask-asked">
      {about && !here && <AskedPlace about={about} />}
      <p className="kd-ask-question">{question || "A picture"}</p>
    </div>
  );
}

export type AskedTurnProps = {
  turn: Turn;
  live: boolean;
  /** It stands still until you answer what Claude asks. */
  waits?: boolean;
  /** All that was said in the running turn, when `turn` is only the end of it: a command from before it can still run. */
  during?: readonly UIMessage[] | undefined;
  changed: ReadonlySet<string> | null;
  /** Shows the comments Claude suggested in the turn, where a pull request's review can take them. */
  Suggested?: ComponentType<{ rest: readonly UIMessage[]; changed: ReadonlySet<string> | null }> | undefined;
  /** Drawn under the lines it is about, which it then doesn't name. */
  here?: boolean;
  /** What Claude reads to answer: a pull request's branch, or the code a session works on. */
  reads?: "branch" | "code";
};

/** One turn: the question, then what Claude wrote, what it is doing, or why it ended early. */
export const AskedTurn = memo(function AskedTurn(props: AskedTurnProps) {
  const { turn, live, changed, Suggested, here = false, reads = "branch" } = props;
  const { during = turn.rest } = props;
  const { shown } = turnParts(turn.rest, turn.info?.error);
  const last = turn.rest.at(-1)?.parts.at(-1);
  return (
    <li>
      {turn.user && <Asked message={turn.user} here={here} />}
      {shown.map((s) => {
        if (s.kind === "text") return <ReplyMarkdown key={s.key} source={s.text} />;
        if (s.kind !== "note") return null;
        // A question sent into the running turn stands where Claude read it.
        if (s.message.role === "user") return <Asked key={s.key} message={s.message} here={here} />;
        return <SessionNote key={s.key} message={s.message} />;
      })}
      {Suggested && <Suggested rest={turn.rest} changed={changed} />}
      {live && last?.type !== "text" && <p className="kd-ask-note">{doingNow(during, reads)}</p>}
      {turn.info?.end === "stopped" && <p className="kd-ask-note">{stoppedWords(turn.info)}.</p>}
      {turn.info?.error !== undefined && (
        <p className="kd-ask-error" role="alert">
          Claude couldn't answer: {turn.info.error}
        </p>
      )}
    </li>
  );
}, sameAsked);

/** `groupTurns` makes every turn anew; one whose messages didn't change isn't drawn again as another streams. */
function sameAsked(prev: AskedTurnProps, next: AskedTurnProps): boolean {
  return (
    prev.live === next.live &&
    prev.changed === next.changed &&
    prev.turn.user === next.turn.user &&
    prev.turn.info === next.turn.info &&
    sameMessages(prev.turn.rest, next.turn.rest) &&
    sameMessages(prev.during ?? [], next.during ?? [])
  );
}

const sameMessages = (a: readonly UIMessage[], b: readonly UIMessage[]) =>
  a.length === b.length && a.every((m, i) => m === b[i]);

/** A question that waits for the turn Claude is in, unless you send it now; `held`, one from before MoonVane closed. */
export function QueuedQuestion(props: {
  text: string;
  held?: true | undefined;
  stopped: boolean | undefined;
  /** Claude Code can take it; until then it waits for the start. */
  started: boolean;
  onSend: () => void;
}) {
  return (
    <div className="kd-ask-queued">
      <p className="kd-ask-question">{questionOf(props.text).question}</p>
      <span className="kd-ask-note">
        {props.stopped
          ? "Not sent: Claude isn't running"
          : props.held
            ? "Not sent yet"
            : props.started
              ? "Goes in when Claude finishes"
              : "Goes in when Claude Code is ready"}
      </span>
      <Button variant="secondary" disabled={props.stopped || !props.started} onClick={props.onSend}>
        Send now
      </Button>
    </div>
  );
}
