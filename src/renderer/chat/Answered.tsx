// What you answered to a question, as a row in the turn where Claude asked it (CT7).

import { type ToolCall, toolInput } from "./turn.js";

/** Where an answer ends in Claude Code's text: an option's preview, your notes, or either closing sentence. */
const AFTER_ANSWER =
  /"[^\w"]{0,3}(?:selected preview:|(?:user )?notes:|You can now continue|Read the answers carefully)/;

/** Your answer to a question of a coordinator's own, as main's result says it; "" until you gave one. */
export function ownAnswerIn(result: string): string {
  // The result can be JSON in a JSON string, so its quotes can be escaped, twice over for one in the answer.
  const [, answer = ""] = /"answer\\?":\\?"(.*)$/s.exec(result) ?? [];
  const [head = "", ...cut] = answer.split("\n…\n");
  const whole = cut.length > 0 ? `${head}…` : head.replace(/\\?"\}"?$/, "");
  return whole.replace(/\\+"/g, '"').replace(/\\+/g, "\\");
}

/**
 * Your answers to an AskUserQuestion, in order. Only the call's result has them, in the form
 * `Your questions have been answered: "Which?"="This", "Then?"="That". You can now continue…`, or for your own words
 * `The user answered: "Which?"="Mine". Read the answers carefully…`.
 */
export function answersOf(call: ToolCall, result: string): string[] {
  const { questions } = toolInput(call);
  if (!Array.isArray(questions)) return [];
  const marks = questions.map((q: { question?: unknown }) => `"${q?.question}"="`);
  return marks.flatMap((mark, i) => {
    const at = result.indexOf(mark);
    if (at < 0) return [];
    const rest = result.slice(at + mark.length);
    const ends = [rest.search(AFTER_ANSWER), ...marks.slice(i + 1).map((later) => rest.indexOf(`", ${later}`))];
    // A long result is cut in its middle (`capResult`), which can be in the middle of an answer.
    const cut = rest.indexOf("\n…\n");
    const found = [...ends, cut].filter((end) => end >= 0);
    if (found.length === 0) return [];
    const end = Math.min(...found);
    return [end === cut ? `${rest.slice(0, end)}…` : rest.slice(0, end)];
  });
}

/** What you did to a card of Claude's, once it has gone. */
export function Answered({ what, words }: { what: "answered" | "started"; words: string }) {
  return (
    <p className="kd-answered">
      <span className="kd-answered-mark" aria-hidden="true">
        ✓
      </span>
      <span>
        You {what} <strong>{words}</strong>
      </span>
    </p>
  );
}
