import type { UIMessage } from "@tanstack/ai";
import { memo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CodePreview, type OpenFileHandler, ReplyMarkdown } from "./Markdown.js";
import {
  type Block,
  shortName,
  type ToolCall,
  type ToolResults,
  type ToolStatus,
  toolLine,
  toolStatus,
  turnBlocks,
} from "./turn.js";

const STATUS_WORD: Record<ToolStatus, string> = { running: "running", done: "done", error: "failed", idle: "stopped" };

/**
 * A call's mark. Running shows the still Spark: the turn's Working, under your words, carries the one spinner.
 * An error is ✗, not a ring.
 */
function ToolMark({ status }: { status: ToolStatus }) {
  if (status === "error") return <span className="kd-tool-x">✗</span>;
  if (status === "running") return <Spark size={12} />;
  return <StatusRing state={status} size={12} />;
}

function ToolLine({ call, status }: { call: ToolCall; status: ToolStatus }) {
  return (
    <div className="kd-tool" data-status={status}>
      <ToolMark status={status} />
      <span className="kd-sr-only">{STATUS_WORD[status]}: </span>
      <span className="kd-tool-text">{toolLine(call)}</span>
    </div>
  );
}

/**
 * A run of tool calls, folded: `12 tool calls · Read 6, Bash 6`. While one runs, the summary also shows that
 * call, so the fold never hides what Claude is doing now.
 */
function ToolGroup({ calls, statuses }: { calls: ToolCall[]; statuses: ToolStatus[] }) {
  const failed = statuses.filter((s) => s === "error").length;
  const runningAt = statuses.indexOf("running");
  const running = runningAt >= 0 ? calls[runningAt] : undefined;
  let status: ToolStatus = "done";
  if (running) status = "running";
  else if (failed) status = "error";
  else if (statuses.includes("idle")) status = "idle";
  const tally = new Map<string, number>();
  for (const c of calls) tally.set(shortName(c.name), (tally.get(shortName(c.name)) ?? 0) + 1);
  const names = [...tally].map(([name, n]) => (n > 1 ? `${name} ${n}` : name)).join(", ");
  return (
    <details className="kd-tools" data-status={status}>
      <summary>
        <ToolMark status={status} />
        <span className="kd-tool-text">
          {calls.length} tool calls · {names}
          {failed > 0 && <span className="kd-tools-failed"> · {failed} failed</span>}
          {running && <span className="kd-tools-now">{toolLine(running)}</span>}
        </span>
      </summary>
      <div className="kd-tools-list">
        {calls.map((c, i) => (
          <ToolLine key={c.id} call={c} status={statuses[i] ?? "idle"} />
        ))}
      </div>
    </details>
  );
}

/** A thinking block: open and streaming while it is the live part, folded once Claude moves on. */
function Thinking({ text, live }: { text: string; live: boolean }) {
  const body = text.trim();
  if (!body) return <div className="kd-think">Thinking…</div>;
  return (
    <details className="kd-think" open={live || undefined}>
      <summary>{live ? "Thinking…" : "Thought"}</summary>
      <div className="kd-think-text">{body}</div>
    </details>
  );
}

/** Claude's text. The turn's final reply gets Preview under it: its Markdown, large in the file preview. */
function Reply({
  block,
  titled,
  onOpenFile,
}: {
  block: Extract<Block, { kind: "text" }>;
  /** Its first paragraph is the turn's result line. */
  titled: boolean;
  onOpenFile?: OpenFileHandler | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const body = (
    <div className="kd-msg kd-read">
      <ReplyMarkdown source={block.content} titled={titled} onOpenFile={onOpenFile} />
    </div>
  );
  if (!block.final) return body;
  return (
    <div className="kd-reply">
      {body}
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
      {everOpened && <CodePreview text={block.content} lang="md" open={open} onClose={() => setOpen(false)} />}
    </div>
  );
}

interface ClaudeTurnProps {
  message: UIMessage;
  results: ToolResults;
  /** The newest message while the turn runs: its last thinking block streams open, unanswered calls run. */
  live: boolean;
  /** The turns' final replies (`finalReplies`): each gets Preview under it. */
  replies: ReadonlySet<string>;
  /** The text whose first paragraph is the turn's result line (`turnResult`), so it isn't repeated here. */
  result: string | null;
  /** Opens a `path:line` reference in Antigravity when known directly (else inherited from FileLinkContext). */
  onOpenFile?: OpenFileHandler | undefined;
}

function samePart(part: UIMessage["parts"][number], at: number, prev: ClaudeTurnProps, next: ClaudeTurnProps): boolean {
  if (part.type === "tool-call") return prev.results.get(part.id) === next.results.get(part.id);
  if (part.type === "text" && part.content.trim()) {
    const key = `${prev.message.id}:${at}`;
    return prev.replies.has(key) === next.replies.has(key) && (prev.result === key) === (next.result === key);
  }
  return true;
}

function sameTurn(prev: ClaudeTurnProps, next: ClaudeTurnProps): boolean {
  if (prev.live || next.live || prev.message !== next.message || prev.onOpenFile !== next.onOpenFile) return false;
  return prev.message.parts.every((part, at) => samePart(part, at, prev, next));
}

/** Claude's side of one message: replies, thinking and tool calls in order (`turnBlocks`). */
export const ClaudeTurn = memo(function ClaudeTurn(props: ClaudeTurnProps) {
  const { message, results, live, replies, result, onOpenFile } = props;
  const status = (call: ToolCall) => toolStatus(call, results, live);
  return (
    <>
      {turnBlocks(message, live, replies).map((block) => {
        switch (block.kind) {
          case "tool":
            return <ToolLine key={block.call.id} call={block.call} status={status(block.call)} />;
          case "group":
            return <ToolGroup key={`g${block.at}`} calls={block.calls} statuses={block.calls.map(status)} />;
          case "thinking":
            return <Thinking key={`t${block.at}`} text={block.content} live={block.live} />;
          default:
            return (
              <Reply
                key={`r${block.at}`}
                block={block}
                titled={result === `${message.id}:${block.at}`}
                onOpenFile={onOpenFile}
              />
            );
        }
      })}
    </>
  );
}, sameTurn);
