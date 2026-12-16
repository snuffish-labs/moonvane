import { BASH_FLAG, type BashResult, NOTICE_FLAG } from "@kladler/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { splitFences } from "./fences.js";
import { CodeBlock } from "./Markdown.js";

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.content : "")).join("");

/**
 * An image thumbnail that opens the image at full size. Escape, a click outside or Close shuts it, and focus goes
 * back to the thumbnail.
 */
function ImageView({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="kd-thumb" aria-label={`View ${alt}`} onClick={() => setOpen(true)}>
        <img src={src} alt={alt} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogBackdrop className="kd-scrim" />
        <DialogContent className="kd-image-viewer" aria-label={alt}>
          <div className="kd-preview-bar">
            <span className="kd-preview-lang">{alt}</span>
            <Button variant="quiet" kbd="Esc" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
          <img className="kd-image-viewer-img" src={src} alt={alt} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The user's words stay as typed; only their ``` blocks show as code, with Preview and Copy. */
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

/** The user's message: their pasted images, then their text. A `! <cmd>` message reads as a command. */
export function UserMessage({ message }: { message: UIMessage }) {
  const images = message.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [`data:${p.source.mimeType};base64,${p.source.value}`] : [],
  );
  const text = textOf(message);
  return (
    <div className="kd-msg kd-msg-user" data-who="You" data-command={text.startsWith("! ") || undefined}>
      {images.length > 0 && (
        <div className="kd-thumbs">
          {images.map((src, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's images never change or reorder.
            <ImageView key={i} src={src} alt={`Image ${i + 1}`} />
          ))}
        </div>
      )}
      <UserText text={text} />
    </div>
  );
}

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
export function SessionNote({ message }: { message: UIMessage }) {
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
}
