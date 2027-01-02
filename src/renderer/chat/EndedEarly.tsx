import { asksToCompact, type ProviderId, type StartedAgain } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { Button } from "../../ui/components/Button.js";
import { providerName } from "../parts/provider-badge.js";
import { knownError } from "./known-errors.js";
import { coordinatorStopped } from "./Stopped.js";
import { saidBy } from "./said.js";
import {
  AGENT_TOOLS,
  stoppedBeforeAnswer,
  type ToolCall,
  type ToolResults,
  type Turn,
  toolInput,
  toolOutputs,
  toolStatus,
} from "./turn.js";
import { EDITS } from "./turn-steps.js";
import { textOf } from "./UserMessage.js";

/** Whether a turn says on top of the assistant's side that it ended early: a stop before an answer, or an error of its own. */
export const endedEarly = (turn: Turn): boolean => turn.info?.error !== undefined || stoppedBeforeAnswer(turn);

/** What Claude Code answers for a call that goes on beside the turn, also one moved there by its timeout or by you. */
const IN_BACKGROUND =
  /running in background with ID|backgrounded by user with ID|moved to the background|agent launched|launched in background|^Monitor started/;

/** Whether a call may still change files after its answer. A subagent runs beside the turn unless its call says not. */
function goesOn(call: ToolCall, output: string): boolean {
  const background = toolInput(call).run_in_background;
  const asked = AGENT_TOOLS.has(call.name) ? background !== false : background === true;
  return asked || IN_BACKGROUND.test(output);
}

/** Whether the assistant changed files in the turn, and nothing it started was cut short or can still change them. */
function filesAsLeft(turn: Turn, results: ToolResults): boolean {
  const calls = turn.rest.flatMap((m) => m.parts.filter((p) => p.type === "tool-call"));
  const outputs = toolOutputs(turn.rest);
  const ended = (call: ToolCall) => ["done", "error"].includes(toolStatus(call, results, false));
  const edited = calls.some((c) => EDITS.has(c.name) && toolStatus(c, results, false) === "done");
  return edited && calls.every((c) => ended(c) && !goesOn(c, outputs.get(c.id) ?? ""));
}

/** Whether the assistant did or wrote anything before the error, which Claude Code writes as Claude's words too. */
const gotSomewhere = ({ rest, info }: Turn) =>
  rest.some((m) =>
    m.parts.some(
      (p) => p.type === "tool-call" || (p.type === "text" && p.content.trim() && p.content.trim() !== info?.error),
    ),
  );

const isYourCompact = ({ user }: Turn) => user !== null && !saidBy(user) && asksToCompact(textOf(user));

/**
 * What became of a turn that an error of its own broke, and what went wrong where its text is known. `again`: you
 * started its session again after it, which a coordinator's error had stopped.
 */
export function endedTitle(turn: Turn, again?: StartedAgain, provider?: ProviderId): string {
  if (again && again.left === undefined) return coordinatorStopped(again);
  const who = providerName(provider);
  const title = isYourCompact(turn)
    ? "The conversation wasn't compacted."
    : gotSomewhere(turn)
      ? `${who} stopped halfway.`
      : `${who} didn't answer.`;
  return [title, knownError(turn.info?.error ?? "")?.what].filter(Boolean).join(" ");
}

/** On top of the assistant's side of a turn that ended early: "Stopped before an answer", or the error in a band. */
export function EndedEarly(props: {
  turn: Turn;
  results: ToolResults;
  /** Nothing was sent after it, so its files and the next message are still about it. */
  newest: boolean;
  /** Its session stopped after it, and you started it again. */
  again: StartedAgain | undefined;
  onRewind: ((message: UIMessage) => void) | undefined;
  provider?: ProviderId | undefined;
}) {
  const { turn, results, newest, onRewind, provider } = props;
  const { user, info } = turn;
  if (!endedEarly(turn)) return null;
  if (info?.error === undefined) return <h4 className="kd-ended-title">Stopped before an answer</h4>;
  const { error } = info;
  const who = providerName(provider);
  // Claude Code keeps a `/compact` as a command, which a conversation can't be cut at.
  const compact = isYourCompact(turn);
  const rewind = user && onRewind && !compact ? () => onRewind(user) : undefined;
  const next = [
    newest && compact && onRewind && `${who} still has the whole conversation. Send /compact to try again.`,
    newest && !info.stored && filesAsLeft(turn, results) && `Your files are as ${who} left them.`,
    // A session that can't be rewound has stopped, so it takes no message either.
    newest && rewind && `${knownError(error)?.carryOn ?? "Send a message to carry on"}, or rewind and ask again.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">{endedTitle(turn, props.again, provider)}</h4>
      {error && <p className="kd-ended-text">{error}</p>}
      {next && <p>{next}</p>}
      {rewind && (
        <Button variant="secondary" onClick={rewind}>
          Rewind to here
        </Button>
      )}
    </div>
  );
}
