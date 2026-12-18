import { BASH_FLAG, type BashResult, NOTICE_FLAG } from "@kladler/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { memo } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { useNote } from "../review/menus.js";
import { splitFences } from "./fences.js";
import { ImageView } from "./ImageView.js";
import { CodeBlock } from "./Markdown.js";

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.content : "")).join("");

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
      data-who="You"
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
      <UserText text={text} />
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
 * code) or a notice such as "Stopped.". Anything else shows nothing.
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
