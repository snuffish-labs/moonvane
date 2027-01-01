// Surface header toolbar, token inspector, node comment bar, and footer actions.

import type { SurfaceSummary } from "@moonvane/dsl";
import { ChevronDown, MessageSquare, Palette, Pencil } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { isMac, modKey } from "../keys.js";
import type { FrameThemeOverride, SurfaceStateApi, ViewportPreset } from "./state.js";

const VIEWPORT_OPTIONS: readonly ViewportPreset[] = ["fit", 360, 768, 1280];
const THEME_OPTIONS: readonly FrameThemeOverride[] = ["auto", "light", "dark"];

type HeaderProps = {
  summary: SurfaceSummary;
  state: SurfaceStateApi;
  hasFrames: boolean;
  hasEditable: boolean;
  hasPrevious: boolean;
  streaming: boolean;
  readOnly?: boolean;
  /** How many questions wait for the user, before `meta`. */
  asks: ReactNode;
  /** Who asked, the revision and what runs, under the title. */
  meta?: ReactNode;
  /** The stage's own buttons, after the surface's. */
  tools?: ReactNode;
  help?: ReactNode;
};

function HeaderSelect({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string;
  options: readonly (readonly [value: string, text: string])[];
  onPick: (value: string) => void;
}) {
  return (
    <span className="kd-surf-field-box" data-icon="end">
      <select className="kd-surf-select" aria-label={label} value={value} onChange={(e) => onPick(e.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown className="kd-surf-icon" aria-hidden="true" />
    </span>
  );
}

function TokenInspectorButton({ state }: { state: SurfaceStateApi }) {
  const [tokensOpen, setTokensOpen] = useState(false);
  const tokenEntries = Object.entries(state.draft.tokens);
  if (tokenEntries.length === 0) return null;
  return (
    <>
      <Button
        variant={tokensOpen ? "primary" : "secondary"}
        aria-expanded={tokensOpen}
        onClick={() => setTokensOpen((o) => !o)}
      >
        <Palette className="kd-surf-icon" aria-hidden="true" />
        Tokens
      </Button>
      {tokensOpen && (
        <section className="kd-surf-token-pop" aria-label="Design tokens">
          <div className="kd-surf-token-pop-head">
            <strong>Tokens</strong>
            <Button variant="quiet" onClick={state.resetTokens}>
              Reset
            </Button>
          </div>
          {tokenEntries.map(([name, val]) => (
            <label key={name} className="kd-surf-token-row">
              <span className="kd-surf-mono">{name}</span>
              <input
                type="text"
                className="kd-surf-input"
                aria-label={`Token ${name}`}
                value={val}
                onChange={(e) => state.setToken(name, e.target.value)}
              />
            </label>
          ))}
        </section>
      )}
    </>
  );
}

function RevisionSwitcher({ state }: { state: SurfaceStateApi }) {
  return (
    <fieldset className="kd-surf-rev-switch" aria-label="Revision view">
      <Button
        variant="quiet"
        aria-pressed={state.draft.revView === "previous"}
        onClick={() => state.setRevView("previous")}
      >
        Previous
      </Button>
      <Button
        variant="quiet"
        aria-pressed={state.draft.revView === "current"}
        onClick={() => state.setRevView("current")}
      >
        Current
      </Button>
      <Button variant="quiet" aria-pressed={state.draft.revView === "diff"} onClick={state.toggleDiff}>
        Diff
      </Button>
    </fieldset>
  );
}

function SurfaceHeader({
  summary,
  state,
  hasFrames,
  hasEditable,
  hasPrevious,
  streaming,
  readOnly = false,
  asks,
  meta,
  tools,
  help,
}: HeaderProps) {
  const commentCount = Object.keys(state.draft.comments).length + state.draft.pins.length;

  return (
    <header className="kd-surf-header">
      <div className="kd-surf-header-title">
        <span className="kd-surf-title">
          {summary.title}
          {help}
        </span>
        <span className="kd-surf-meta">
          {asks}
          {meta}
        </span>
        {streaming && (
          <span className="kd-surf-badge" data-tone="accent">
            streaming
          </span>
        )}
      </div>

      <div className="kd-surf-header-tools">
        {hasFrames && (
          <>
            <HeaderSelect
              label="Viewport width"
              value={String(state.draft.viewport)}
              options={VIEWPORT_OPTIONS.map((vp) => [String(vp), vp === "fit" ? "Fit" : `${vp}px`])}
              onPick={(v) => state.setViewport(v === "fit" ? "fit" : (Number(v) as ViewportPreset))}
            />
            <HeaderSelect
              label="Frame theme"
              value={state.draft.frameTheme}
              options={THEME_OPTIONS.map((t) => [t, t])}
              onPick={(v) => state.setFrameTheme(v as FrameThemeOverride)}
            />
          </>
        )}

        {!readOnly && (
          <Button
            variant={state.draft.mode === "comment" ? "primary" : "secondary"}
            aria-pressed={state.draft.mode === "comment"}
            onClick={() => state.setMode("comment")}
          >
            <MessageSquare className="kd-surf-icon" aria-hidden="true" />
            Comment{commentCount > 0 ? ` (${commentCount})` : ""}
          </Button>
        )}

        {!readOnly && hasEditable && (
          <Button
            variant={state.draft.mode === "edit" ? "primary" : "secondary"}
            aria-pressed={state.draft.mode === "edit"}
            onClick={() => state.setMode("edit")}
          >
            <Pencil className="kd-surf-icon" aria-hidden="true" />
            Edit copy
          </Button>
        )}

        {!readOnly && <TokenInspectorButton state={state} />}
        {hasPrevious && <RevisionSwitcher state={state} />}
        {tools}
      </div>
    </header>
  );
}

/** The header with the open comment's or pin's note under it, which the stage keeps in view as one. */
export function SurfaceTop({ takesNotes, ...header }: HeaderProps & { takesNotes: boolean }) {
  return (
    <div className="kd-surf-top">
      <SurfaceHeader {...header} />
      {takesNotes && !header.readOnly && (
        <>
          <CommentEditorBar state={header.state} />
          <PinEditorBar state={header.state} />
        </>
      )}
    </div>
  );
}

function CommentEditorBar({ state }: { state: SurfaceStateApi }) {
  const target = state.draft.activeCommentTarget;
  if (!target) return null;
  const value = state.draft.comments[target] ?? "";

  return (
    <section className="kd-surf-comment-bar" aria-label={`Comment on ${target}`}>
      <span className="kd-surf-mono">@{target}</span>
      <input
        type="text"
        className="kd-surf-input"
        aria-label={`Comment note for ${target}`}
        placeholder="Add a note on this element…"
        value={value}
        onChange={(e) => state.setComment(target, e.target.value)}
      />
      <Button variant="quiet" onClick={() => state.setActiveCommentTarget(null)}>
        Done
      </Button>
    </section>
  );
}

/** The open pin's note. It takes the focus when a pin opens, and gives it back to the pin when done. */
function PinEditorBar({ state }: { state: SurfaceStateApi }) {
  const { pins, activePin } = state.draft;
  const barRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (activePin !== null) inputRef.current?.focus();
  }, [activePin]);
  const index = pins.findIndex((p) => p.id === activePin);
  const pin = pins[index];
  if (!pin) return null;
  const name = `Pin ${index + 1}`;
  const done = () => {
    barRef.current?.closest(".kd-surf")?.querySelector<HTMLElement>(`[data-pin="${pin.id}"]`)?.focus();
    state.setActivePin(null);
  };

  return (
    <section ref={barRef} className="kd-surf-comment-bar" aria-label={`${name} on ${pin.target}`}>
      <span className="kd-surf-mono">
        {name} @{pin.target}
      </span>
      <input
        ref={inputRef}
        type="text"
        className="kd-surf-input"
        aria-label={`Note for ${name}`}
        placeholder="Add a note on this spot…"
        value={pin.note}
        onChange={(e) => state.updatePin(pin.id, { note: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
          // Else the rest of this press lands on the pin, which has the focus by then, and opens the note again.
          e.preventDefault();
          done();
        }}
      />
      <Button variant="quiet" onClick={() => state.removePin(pin.id)}>
        Delete pin
      </Button>
      <Button variant="quiet" onClick={done}>
        Done
      </Button>
    </section>
  );
}

type FooterProps = {
  summary: SurfaceSummary;
  state: SurfaceStateApi;
  onAcceptRecommended: () => void;
  onSend: () => void;
};

export function SurfaceFooter({ summary, state, onAcceptRecommended, onSend }: FooterProps) {
  const commentCount = Object.keys(state.draft.comments).length + state.draft.pins.length;
  // A note can be all that is left to send, once the comments it came with have been.
  const showFooter = summary.wait || summary.choices.length > 0 || commentCount > 0 || state.draft.note !== "";
  if (!showFooter) return null;
  const recommended = summary.choices.find((c) => c.id === summary.recommended)?.title ?? summary.recommended;

  return (
    <footer className="kd-surf-footer">
      <input
        type="text"
        className="kd-surf-input kd-surf-note-input"
        aria-label="Note to Claude"
        placeholder="Add a note for Claude"
        value={state.draft.note}
        onChange={(e) => state.setNote(e.target.value)}
      />
      {recommended && (
        <Button variant="secondary" kbd="↵" title={`Accept ${recommended}`} onClick={onAcceptRecommended}>
          <span className="kd-surf-accept">Accept {recommended}</span>
        </Button>
      )}
      <Button variant="primary" kbd={modKey(isMac(), "↵")} onClick={onSend}>
        Send
      </Button>
    </footer>
  );
}
