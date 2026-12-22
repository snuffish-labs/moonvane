import type { UIMessage } from "@tanstack/ai";
import { memo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Answered } from "./Answered.js";
import { CodePreview, ReplyMarkdown } from "./Markdown.js";
import { outcomeOf } from "./outcome.js";
import { Receipt, Steps } from "./Receipt.js";
import { type ToolCall, type ToolResults, toolOutputs, toolStatus } from "./turn.js";
import { receiptGroups, turnParts } from "./turn-steps.js";
import { SessionNote } from "./UserMessage.js";

/** Claude's text. The turn's final reply gets Preview under it: its Markdown, large in the file preview. */
function Reply({
  text,
  final,
  titled,
}: {
  text: string;
  final: boolean;
  /** Its first paragraph is the turn's result line. */
  titled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  return (
    <div className="kd-reply">
      <div className="kd-msg kd-read">
        <ReplyMarkdown source={text} titled={titled} />
      </div>
      {final && (
        <div className="kd-reply-actions">
          <Button
            variant="quiet"
            onClick={() => {
              setEverOpened(true);
              setOpen(true);
            }}
          >
            Preview
          </Button>
        </div>
      )}
      {everOpened && <CodePreview text={text} lang="md" open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}

interface ClaudeTurnProps {
  /** Claude's messages of the turn, and the session's notes among them. */
  messages: readonly UIMessage[];
  results: ToolResults;
  /** The turn runs: unanswered calls are running, and its newest text isn't final yet. */
  live: boolean;
  /** The text whose first paragraph is the turn's result line (`turnResult`), so it isn't repeated here. */
  result: string | null;
}

function sameTurn(prev: ClaudeTurnProps, next: ClaudeTurnProps): boolean {
  if (prev.live !== next.live || prev.result !== next.result) return false;
  if (prev.messages.length !== next.messages.length) return false;
  return prev.messages.every(
    (m, i) =>
      m === next.messages[i] &&
      m.parts.every((p) => p.type !== "tool-call" || prev.results.get(p.id) === next.results.get(p.id)),
  );
}

/** Claude's side of one turn: the receipt of what it did, every step in order behind a link, then what it wrote. */
export const ClaudeTurn = memo(function ClaudeTurn({ messages, results, live, result }: ClaudeTurnProps) {
  const [open, setOpen] = useState(false);
  const { steps, shown } = turnParts(messages);
  const outputs = toolOutputs(messages);
  const outcome = (call: ToolCall) => outcomeOf(call, toolStatus(call, results, live), outputs.get(call.id) ?? "");
  const calls = steps.flatMap((s) => (s.kind === "call" ? [s.call] : []));
  return (
    <>
      {calls.length > 0 && <Receipt groups={receiptGroups(calls, outcome)} live={live} onMore={() => setOpen(true)} />}
      {steps.length > 0 && <Steps steps={steps} outcome={outcome} open={open} onOpen={setOpen} />}
      {shown.map((s) => {
        if (s.kind === "note") return <SessionNote key={s.key} message={s.message} />;
        if (s.kind === "answers") return <Answered key={s.key} answers={s.answers} />;
        return <Reply key={s.key} text={s.text} final={s.last && !live} titled={result === s.key} />;
      })}
    </>
  );
}, sameTurn);
