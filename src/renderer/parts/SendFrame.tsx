// The sheet that shows all that is sent to Azure DevOps before it is sent (decision 0059): a comment, a move or new
// tasks. Only its last button sends.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isMac, modKey } from "../keys.js";
import "./send.css";

export const sendKey = (e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey">) =>
  e.key === "Enter" && (e.metaKey || e.ctrlKey);

/** A title that names a place someone else named, which gives way when it is long. */
export type PlacedTitle = { before: string; place: string; after: string };

export const inFull = (title: string | PlacedTitle) =>
  typeof title === "string" ? title : `${title.before} ${title.place} ${title.after}`;

function Title({ title }: { title: string | PlacedTitle }) {
  if (typeof title === "string") return <h2 className="kd-sheet-title">{title}</h2>;
  return (
    <h2 className="kd-sheet-title kd-send-title" title={inFull(title)}>
      <span>{`${title.before} `}</span>
      <span>{title.place}</span>
      <span>{` ${title.after}`}</span>
    </h2>
  );
}

export function SendFrame(props: {
  title: string | PlacedTitle;
  /** What is wrong, over everything else. */
  wrong?: { head: string; why: string } | null;
  /** It is on its way: nothing can be closed or sent. */
  busy: boolean;
  /** Nothing more can come of this sheet: only Close is left. */
  over: boolean;
  /** Beside the buttons: what is sent. */
  note: ReactNode;
  /** What the button that sends says. */
  send: string;
  disabled?: boolean;
  onSend: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { title, wrong, busy, over, note, send, disabled = false, onSend, onClose, children } = props;
  // Send takes the focus with it when it is disabled or goes; the keys must keep acting in the dialog.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || over) body.current?.focus();
  }, [busy, over]);
  const off = busy || over || disabled;
  // The page behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (!sendKey(e)) return;
    e.preventDefault();
    // Held down, the press that opened the sheet would send it unread.
    if (!e.repeat && !off) onSend();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent finalFocus="none" className="kd-sheet kd-send" aria-label={inFull(title)} onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <Title title={title} />
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          {wrong && (
            <div className="kd-send-wrong" role="alert">
              <b>
                <StatusRing state="error" size={14} />
                {wrong.head}
              </b>
              <p>{wrong.why}</p>
            </div>
          )}
          {children}
        </div>
        {!over && (
          <footer className="kd-sheet-actions">
            <p className="kd-sheet-note">{note}</p>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={off} onClick={onSend}>
              {send}
            </Button>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
