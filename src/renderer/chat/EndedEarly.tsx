import type { UIMessage } from "@tanstack/ai";
import { Button } from "../../ui/components/Button.js";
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

/** Whether a turn says on top of Claude's side that it ended early: a stop before an answer, or an error of its own. */
export const endedEarly = (turn: Turn): boolean => turn.info?.error !== undefined || stoppedBeforeAnswer(turn);

/** What went wrong in plain words, and how to carry on, by what Claude Code writes about it. */
const KNOWN: { said: RegExp; what: string; carryOn?: string }[] = [
  {
    said: /hit your .*limit/i,
    what: "You've reached your limit.",
    carryOn: "Send a message once it resets to carry on",
  },
  {
    said: /out of (extra usage|usage credits)/i,
    what: "Your usage is used up.",
    carryOn: "Send a message once your limit resets or more usage has been added",
  },
  {
    said: /org is out of usage|credit balance is too low/i,
    what: "There are no funds left to pay for Claude.",
    carryOn: "Send a message once funds have been added",
  },
  { said: /prompt is too long/i, what: "The conversation is too long.", carryOn: "Send /compact to make room" },
  { said: /\b529\b|overloaded/i, what: "The API was overloaded." },
  { said: /API Error: 5\d\d/, what: "The API had an error." },
  { said: /unable to connect to API|connection error/i, what: "The API couldn't be reached." },
];

/** What Claude Code answers for a call that goes on beside the turn, also one moved there by its timeout or by you. */
const IN_BACKGROUND =
  /running in background with ID|backgrounded by user with ID|moved to the background|agent launched|launched in background|^Monitor started/;

/** Whether a call may still change files after its answer. A subagent runs beside the turn unless its call says not. */
function goesOn(call: ToolCall, output: string): boolean {
  const background = toolInput(call).run_in_background;
  const asked = AGENT_TOOLS.has(call.name) ? background !== false : background === true;
  return asked || IN_BACKGROUND.test(output);
}

/** Whether Claude changed files in the turn, and nothing it started was cut short or can still change them. */
function filesAsLeft(turn: Turn, results: ToolResults): boolean {
  const calls = turn.rest.flatMap((m) => m.parts.filter((p) => p.type === "tool-call"));
  const outputs = toolOutputs(turn.rest);
  const ended = (call: ToolCall) => ["done", "error"].includes(toolStatus(call, results, false));
  const edited = calls.some((c) => EDITS.has(c.name) && toolStatus(c, results, false) === "done");
  return edited && calls.every((c) => ended(c) && !goesOn(c, outputs.get(c.id) ?? ""));
}

/** Whether Claude did or wrote anything before the error, which Claude Code writes as Claude's words too. */
const gotSomewhere = ({ rest, info }: Turn) =>
  rest.some((m) =>
    m.parts.some(
      (p) => p.type === "tool-call" || (p.type === "text" && p.content.trim() && p.content.trim() !== info?.error),
    ),
  );

const knownError = (error: string) => KNOWN.find((k) => k.said.test(error));

/** What became of a turn that an error of its own broke, and what went wrong where its text is known. */
export function endedTitle(turn: Turn): string {
  const title = gotSomewhere(turn) ? "Claude stopped halfway." : "Claude didn't answer.";
  return [title, knownError(turn.info?.error ?? "")?.what].filter(Boolean).join(" ");
}

/** On top of Claude's side of a turn that ended early: "Stopped before an answer", or the error in a band. */
export function EndedEarly(props: {
  turn: Turn;
  results: ToolResults;
  /** Nothing was sent after it, so its files and the next message are still about it. */
  newest: boolean;
  onRewind: ((message: UIMessage) => void) | undefined;
}) {
  const { turn, results, newest, onRewind } = props;
  const { user, info } = turn;
  if (!endedEarly(turn)) return null;
  if (info?.error === undefined) return <h4 className="kd-ended-title">Stopped before an answer</h4>;
  const { error } = info;
  const rewind = user && onRewind ? () => onRewind(user) : undefined;
  const next = [
    newest && !info.stored && filesAsLeft(turn, results) && "Your files are as Claude left them.",
    // A session that can't be rewound has stopped, so it takes no message either.
    newest && rewind && `${knownError(error)?.carryOn ?? "Send a message to carry on"}, or rewind and ask again.`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">{endedTitle(turn)}</h4>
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
