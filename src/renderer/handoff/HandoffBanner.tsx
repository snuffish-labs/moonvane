// The strip over the chat of a session started from a handoff (plan M4 HO1d, board I · 3 The next session starts lean):
// which handoff, how big, from which phase's session and when, with Open to read it and Ask phase N (HO3c). A phase
// started on its own (HO4b) also offers Stop and Edit.

import { useEffect } from "react";
import type { HandoffLink } from "../../main/plans/handoffs.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { ageOf } from "../clock.js";
import { isMac, modKey, typing, windowKey } from "../keys.js";

/** About how many tokens, as the board writes them: `520`, `2.1k`. */
const tokens = (n: number) => (n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`);

/** Two phases and the handoff between them, as the board draws it. */
export const HandoffIcon = () => (
  <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" className="kd-handoff-icon">
    <circle cx="3.5" cy="8" r="2" fill="none" />
    <circle cx="12.5" cy="8" r="2" fill="none" />
    <path d="M5.5 8h5" />
  </svg>
);

export function HandoffBanner(props: {
  link: HandoffLink;
  now: number;
  onOpen: () => void;
  onAsk: () => void;
  /** Only on a phase started on its own: ends this session, keeping the handoff. */
  onStop?: () => void;
  /** Only on a phase started on its own: ends this session and opens the handoff to change and start again. */
  onEdit?: () => void;
}) {
  const { link, now, onOpen, onAsk } = props;
  const age = ageOf(now - link.at);
  const when = age === "now" ? "just now" : `${age} ago`;
  const name = link.file.split(/[\\/]/).at(-1) ?? link.file;
  const fromText = link.phase === null ? when : `from session ${link.phase}, ${when}`;
  return (
    <div className="kd-handoff-banner">
      <HandoffIcon />
      <p className="kd-handoff-banner-text">
        <b>
          {link.phase === null
            ? "Started from the earlier session's handoff"
            : `Started from the phase ${link.phase} handoff`}
        </b>
        <span>
          {name} · {tokens(link.tokens)} tokens · {fromText}
        </span>
      </p>
      <div className="kd-handoff-banner-actions">
        <Button variant="quiet" onClick={onOpen}>
          Open
        </Button>
        <Button variant="secondary" onClick={onAsk}>
          {link.phase === null ? "Ask earlier session" : `Ask phase ${link.phase}`}
        </Button>
        {props.onEdit && (
          <Button variant="secondary" onClick={props.onEdit}>
            Edit
          </Button>
        )}
        {props.onStop && (
          <Button variant="secondary" onClick={props.onStop}>
            Stop
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Shown in place of HandoffBanner when Stop or Edit stops an auto-started phase that modified files (PL15, Direction B,
 * board PL15-stop-edit-files): lets the user keep those files or revert only this phase's edits before restarting.
 */
export function StoppedFilesBanner(props: {
  phase: number;
  fromPhase: number | null;
  files: readonly string[];
  edit: boolean;
  busy?: boolean;
  visible?: boolean;
  mac?: boolean;
  onKeep: () => void;
  onRevert: () => void;
}) {
  const { phase, fromPhase, files, edit, busy = false, visible = true, mac = isMac(), onKeep, onRevert } = props;
  useEffect(() => {
    if (!visible || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter" || e.defaultPrevented || e.repeat || typing(e.target) || layerOpen()) return;
      e.preventDefault();
      onKeep();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, busy, mac, onKeep]);

  const count = files.length;
  const first = files[0] ?? "";
  const summary = count > 1 ? `${first} +${count - 1}` : first;
  const fromLabel = fromPhase !== null ? `the Phase ${fromPhase} handoff` : "the handoff";
  const heading = `Phase ${phase} stopped — ${count} ${count === 1 ? "file" : "files"} modified in the folder`;
  return (
    <section className="kd-stopped-files" aria-label={heading}>
      <div className="kd-stopped-files-head">
        <span className="kd-stopped-files-title">
          <StatusRing state="waiting" size={12} />
          <b>{heading}</b>
        </span>
        {summary && (
          <span className="kd-stopped-files-list" title={files.join("\n")}>
            {summary}
          </span>
        )}
      </div>
      <p className="kd-stopped-files-copy">
        Keep Phase {phase}&apos;s edits in the working tree so the {edit ? "new" : "next"} run builds on them, or revert
        them before restarting from {fromLabel}.
      </p>
      <div className="kd-stopped-files-actions">
        <Button variant="secondary" disabled={busy} onClick={onRevert}>
          Revert Phase {phase} edits
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy} onClick={onKeep}>
          {edit ? "Keep files & edit handoff" : "Keep files"}
        </Button>
      </div>
    </section>
  );
}
