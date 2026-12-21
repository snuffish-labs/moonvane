import { BASH_FLAG, type BashResult, NOTICE_FLAG } from "@moonvane/core/protocol";
import { parseReply } from "@moonvane/dsl";
import type { UIMessage } from "@tanstack/ai";
import { memo, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { useNote } from "../review/menus.js";
import { splitFences } from "./fences.js";
import { ImageView } from "./ImageView.js";
import { CodeBlock } from "./Markdown.js";

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.content : "")).join("");

export type ParsedSurfaceChatMessage = {
  kind: "action" | "reply";
  surfaceId: string;
  summary: string;
};

const SURFACE_EVENT_RE = /^surface-event\s+"([^"]+)"\s*\{\s*action\s+"([^"]+)"/;

/** "2 edits", "1 comment", or nothing for none. */
const counted = (list: readonly unknown[] | undefined, noun: string): string[] =>
  list?.length ? [`${list.length} ${noun}${list.length === 1 ? "" : "s"}`] : [];

/** Recognizes compact `surface-event` and detached `reply` DSL turns submitted to Claude. */
export function parseSurfaceChatMessage(text: string): ParsedSurfaceChatMessage | null {
  const trimmed = text.trim();
  const eventMatch = SURFACE_EVENT_RE.exec(trimmed);
  if (eventMatch) {
    const [, surfaceId = "", action = ""] = eventMatch;
    return { kind: "action", surfaceId, summary: `Action: ${action}` };
  }
  if (!trimmed.startsWith('reply "')) return null;
  const parsed = parseReply(trimmed);
  if (!parsed.reply || parsed.diagnostics.length > 0) return null;
  const r = parsed.reply;
  const parts: string[] = [];
  if (r.pick?.length) parts.push(`Picked: ${r.pick.join(", ")}`);
  if (r.action) parts.push(`Action: ${r.action.name}`);
  parts.push(...counted(r.edits, "edit"), ...counted(r.comments, "comment"), ...counted(r.pins, "pin"));
  if (r.note) parts.push(r.note);
  return {
    kind: "reply",
    surfaceId: r.surfaceId,
    summary: parts.length > 0 ? parts.join(" · ") : "Submitted reply",
  };
}

function SurfaceChatPill({ parsed, raw }: { parsed: ParsedSurfaceChatMessage; raw: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="kd-surface-msg">
      <button
        type="button"
        className="kd-surface-msg-pill"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="kd-surface-msg-id">{parsed.surfaceId}</span>
        <span className="kd-surface-msg-summary">{parsed.summary}</span>
        <span className="kd-surface-msg-toggle">{expanded ? "Hide" : "Details"}</span>
      </button>
      {expanded && <pre className="kd-surface-msg-raw">{raw}</pre>}
    </div>
  );
}

/** The first paragraph, and how many more there are; a ``` block counts as one. */
function firstParagraph(text: string): { first: string; more: number } {
  const [lead, ...rest] = splitFences(text.trim());
  // Words come first in the fold, so a message that opens with a long paste shows whole and scrolls on its side.
  if (lead?.kind !== "text") return { first: text, more: 0 };
  const paragraphs = (s: string) => s.split(/\n\s*\n/).filter((p) => p.trim());
  const [first = "", ...others] = paragraphs(lead.text);
  return {
    first,
    more: others.length + rest.reduce((n, s) => n + (s.kind === "code" ? 1 : paragraphs(s.text).length), 0),
  };
}

/** The user's words, folded to the first lines of their first paragraph, so the turn's state under them stays near. */
function FoldedText({ text }: { text: string }) {
  const { first, more } = firstParagraph(text);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const words = useRef<HTMLDivElement>(null);
  // Whether the clamp cuts anything depends on how wide the side is.
  useEffect(() => {
    const el = words.current;
    if (!el || open) return;
    const watch = new ResizeObserver(() => setCut(el.scrollHeight > el.clientHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, [open]);
  let label = more > 0 ? `${more} more paragraph${more === 1 ? "" : "s"}` : "Show all";
  if (open) label = "Show less";
  return (
    <>
      <div ref={words} className="kd-ask" data-folded={(!open && !text.trimStart().startsWith("```")) || undefined}>
        <UserText text={open ? text : first} />
      </div>
      {(open || more > 0 || cut) && (
        <button type="button" className="kd-ask-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {label}
        </button>
      )}
    </>
  );
}

/** The user's words stay as typed; only their ``` blocks show as code, in the code view. */
function UserText({ text }: { text: string }) {
  return (
    <>
      {splitFences(text).map((s, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
        if (s.kind === "text") return <span key={i}>{s.text}</span>;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
          <CodeBlock key={i}>
            <code className={s.lang ? `language-${s.lang}` : undefined}>{s.code}</code>
          </CodeBlock>
        );
      })}
    </>
  );
}

/**
 * The user's message: their pasted images, then their text. A `! <cmd>` message reads as a command. With
 * `onRewind`, a Rewind button shows on hover or focus. Its right-click menu (board B2) has Rewind to here, where there
 * is one, and Copy, which says "Copied" or why it couldn't under the text.
 */
export const UserMessage = memo(function UserMessage({
  message,
  onRewind,
}: {
  message: UIMessage;
  onRewind?: ((message: UIMessage) => void) | undefined;
}) {
  const images = message.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [`data:${p.source.mimeType};base64,${p.source.value}`] : [],
  );
  const text = textOf(message);
  const surfaceMsg = images.length === 0 ? parseSurfaceChatMessage(text) : null;
  const { note, copy } = useNote();
  const rewind = onRewind ? () => onRewind(message) : undefined;
  return (
    <ContextMenu
      className="kd-msg kd-msg-user"
      top={{ kind: "none", label: "Your message" }}
      groups={[
        [
          ...(rewind ? [{ label: "Rewind to here", onSelect: rewind }] : []),
          { label: "Copy", onSelect: () => void copy(text, "your message") },
        ],
      ]}
      data-command={text.startsWith("! ") || undefined}
    >
      {images.length > 0 && (
        <div className="kd-thumbs">
          {images.map((src, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's images never change or reorder.
            <ImageView key={i} src={src} alt={`Image ${i + 1}`} />
          ))}
        </div>
      )}
      {surfaceMsg ? <SurfaceChatPill parsed={surfaceMsg} raw={text} /> : <FoldedText text={text} />}
      {rewind && (
        <span className="kd-rewind">
          <Button variant="secondary" onClick={rewind}>
            Rewind to here
          </Button>
        </span>
      )}
      {note}
    </ContextMenu>
  );
});

/** Why a `! <cmd>` didn't end cleanly, or "" when it did. */
function commandProblem(result: BashResult): string {
  if (result.timedOut) return "stopped after 2 minutes";
  if (result.exitCode === null) return "did not run to the end";
  return result.exitCode ? `exit code ${result.exitCode}` : "";
}

/**
 * A message from the session rather than a person: a `! <cmd>` result (empty output says so, a failure its exit
 * code) or a notice such as why the turn ended with an error. Anything else shows nothing.
 */
export const SessionNote = memo(function SessionNote({ message }: { message: UIMessage }) {
  const result = message.metadata?.[BASH_FLAG] as BashResult | undefined;
  if (result) {
    const problem = commandProblem(result);
    return (
      <div className="kd-command" data-failed={Boolean(problem) || undefined}>
        <pre className="kd-command-output">{result.output || "(no output)"}</pre>
        {problem && <div className="kd-command-problem">{problem}</div>}
      </div>
    );
  }
  return message.metadata?.[NOTICE_FLAG] ? <div className="kd-notice">{textOf(message)}</div> : null;
});
