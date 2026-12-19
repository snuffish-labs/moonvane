import { useAppHotkeys } from "@tanstack/react-hotkeys";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { frameKeyEvent, type ParentMsg, QUOTE_MAX } from "../../shared/frame-protocol";
import type { Collected } from "../../shared/frame-session";
import { CAPS, type ScreenCard, type Verdict } from "../../shared/protocol";
import type { QuoteSelection } from "../chat/Quote";
import { Kbd } from "../chrome/Hotkeys";
import { SHEET_KEY } from "../chrome/pane-keys";
import { useFrameSession } from "../frame/use-frame-session";
import {
  isOptionsLayout,
  onPreferences,
  savedOptionsLayout,
  savedScreenTheme,
  saveOptionsLayout,
} from "../preferences";
import { screenDraftStore } from "../state/screen-draft";
import { pad, topicOf } from "../state/screen-topics";
import { PHONE_QUERY, useMediaQuery } from "../state/useMediaQuery";
import { AppPopover } from "../ui/AppPopover";
import { ContactSheet, sheetTitle } from "./ContactSheet";
import { ContactStrip, type ScreenBrowse } from "./ContactStrip";
import { type DrawToolSpec, DrawTools } from "./DrawTools";
import { LIVE_KEY } from "./LivePane";
import { ScreenFinder } from "./ScreenFinder";
import { TokensPanel } from "./TokensPanel";
import { type OptionsLayout, OptionsLayouts, step as stepZoom, ViewWidths, ZoomControl } from "./ZoomControl";

/** The inspector's three answers, as the *Review a screen* board labels them. */
const VERDICTS: { value: Verdict; label: string; title: string }[] = [
  { value: "decide", label: "Decide", title: "Decide now with what you picked" },
  { value: "defer", label: "Defer", title: "Tell Claude to leave this open for now" },
  { value: "delegate", label: "Ask", title: "Tell Claude someone else decides this" },
];
export type ScreenPaneHandle = {
  /** Decide, defer or delegate: what the user chose next to Send. */
  verdict: () => Verdict;
  /** Current picks from the frame (asks it, falls back to the last state it reported); `combined` as above. */
  collect: () => Promise<Collected>;
  /** The footer's optional message for the whole screen, trimmed. */
  note: () => string;
  /** The user has picked, typed or commented here and not sent it: a new screen waits in the inbox instead. */
  dirty: () => boolean;
  /** Accept recommended: the frame picks the recommendation and answers with it, marked `acceptedDefault`; null when not offered. */
  accept: () => Promise<Collected | null>;
};

import { ACCEPT_KEY } from "../chrome/pane-keys";

/** The pane's own key (src/web/chrome/pane-keys.ts). */
export { ACCEPT_KEY };

const NOTE_PLACEHOLDERS: Record<Verdict, string> = {
  decide: "Note for Claude",
  defer: "Why wait, and until when…",
  delegate: "Who should decide, and what they need to know…",
};

type Props = {
  screen: ScreenCard;
  /** Set once the user sent this screen: it stays in view, dimmed, until Claude shows the next one. */
  sent?: { busy: boolean } | null;
  disabled: boolean;
  onSend: () => void;
  onEvent: (event: unknown) => void;
  /** Text selected in the frame, placed in viewport coordinates; null when the selection ends. */
  onSelection?: (q: QuoteSelection | null) => void;
  /** Where this screen sits among every screen shown, with the step buttons (absent at either end). */
  nav?: ScreenNav;
  /** An earlier screen, looked at again: read-only, nothing reaches Claude. `onExit` returns to the current one. */
  preview?: { onExit: () => void; exitLabel: string } | null;
  /** Kept mounted but out of view while an earlier screen is previewed, so its picks survive. */
  hidden?: boolean;
  /** Opens the compare view for this screen; absent when there is nothing to compare it with. */
  onCompare?: () => void;
  /** Opens the Live pane (the user's running app). */
  onLive?: () => void;
  /** Set while the screen waits for the user: picks and the note are saved under it and put back after a reload. */
  draftKey?: string;
  /** Hides the chat so the screen fills the window, or brings it back; absent hides the button. */
  onMaximize?: () => void;
  maximized?: boolean;
  /** A key the frame passed up because it has focus; the app decides which hotkeys may act on it. */
  onFrameKey?: (e: KeyboardEvent) => void;
  /** The Inbox button, when two or more screens wait. */
  inbox?: ReactNode;
  /** Accept recommended was pressed; absent hides the button. */
  onAccept?: () => void;
  /** The contract chip, at the toolbar's right end. */
  contract?: ReactNode;
  /** Exports the session's screens; it sits at the end of the View menu. */
  exportButton?: ReactNode;
  /** The connection is down: Send waits for it, and the picks are kept. */
  offline?: boolean;
};

export type ScreenNav = {
  /** The shown screen's topic, from 1, among `total` topics: what ‹ › step through. */
  index: number;
  total: number;
  onBack?: () => void;
  onForward?: () => void;
  /** Topics and the strip, sheet and finder state; absent where they are not offered. */
  browse?: ScreenBrowse;
};

/** ‹ 01 / 05 › (‹ 01/05 › on the phone): steps topics, not screens. */
export function ScreenSteps({ nav }: { nav: ScreenNav }) {
  const hotkeys = useAppHotkeys();
  const phone = useMediaQuery(PHONE_QUERY);
  // The board's header shows only "03 / 03": on a keyboard ⌥← and ⌥→ step, and the strip's frames open a topic.
  if (!phone)
    return (
      <span className="steps">
        <span className="steps-count" title={`Topic ${nav.index} of ${nav.total}`}>
          {pad(nav.index)} / {pad(nav.total)}
        </span>
      </span>
    );
  return (
    <span className="steps">
      <button type="button" title="Step back to the previous topic" disabled={!nav.onBack} onClick={nav.onBack}>
        <span aria-hidden="true">‹</span>
        <span className="visually-hidden">Previous topic</span>
        <Kbd hotkey={hotkeys["screen.back.arrow"]} />
      </button>
      <span className="steps-count" title={`Topic ${nav.index} of ${nav.total}`}>
        {pad(nav.index)}/{pad(nav.total)}
      </span>
      <button type="button" title="Step forward to the next topic" disabled={!nav.onForward} onClick={nav.onForward}>
        <Kbd hotkey={hotkeys["screen.forward.arrow"]} />
        <span className="visually-hidden">Next topic</span>
        <span aria-hidden="true">›</span>
      </button>
    </span>
  );
}

/**
 * The caption on the stage's top edge: `01 / 05 ▴ · header-styles · v3 of 3`. The number is the
 * topic's, as in the steps, strip and finder; with `strip` it is a button that opens and closes the strip.
 * `carried` names the earlier version whose picks came back (`↳ from header-styles-v2.html`).
 */
export function FrameCaption({
  index,
  total,
  name,
  version,
  versions,
  strip,
  carried,
}: {
  index: number;
  total: number;
  name?: string;
  version?: number;
  versions?: number;
  strip?: { open: boolean; onToggle: () => void };
  carried?: string;
}) {
  const no = `${pad(index)} / ${pad(total)}`;
  return (
    <span className="frame-cap">
      {strip ? (
        <button
          type="button"
          className="frame-no"
          aria-expanded={strip.open}
          aria-label={`Topic ${index} of ${total}: ${strip.open ? "hide" : "show"} the strip`}
          title={strip.open ? "Hide the strip" : "Show every topic in a strip"}
          onClick={strip.onToggle}
        >
          {no} {strip.open ? "▴" : "▾"}
        </button>
      ) : (
        <span className="frame-no" title={`Topic ${index} of ${total}`}>
          {no}
        </span>
      )}
      {name && (
        <span className="frame-topic">
          · {name}
          {versions && versions > 1 ? ` · v${version} of ${versions}` : ""}
        </span>
      )}
      {carried && (
        <span
          className="carried"
          title="Your picks and comments on the earlier version were put back here; change or remove what no longer applies"
        >
          ↳ from {carried}
        </span>
      )}
    </span>
  );
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The screen pane: header, cross-origin frame, footer summary and Send (pick A layout, pick B comments). */
/** The saved screen theme as the pane's dark pick: null follows the app. */
const themePick = (): boolean | null => {
  const theme = savedScreenTheme();
  return theme === "app" ? null : theme === "dark";
};

const TOOL_BUTTONS: DrawToolSpec[] = [
  { tool: "box", label: "▭ Box", key: "B", title: "Drag a box over an area" },
  {
    tool: "pen",
    label: "〰 Pen",
    key: "W",
    title: "Draw freehand: circle or underline something; strokes share one note until you type it",
  },
  { tool: "arrow", label: "↗ Arrow", key: "A", title: "Drag from one thing to another; Claude reads it as from → to" },
];

type ModeControlsProps = {
  active: boolean;
  commentMode: boolean;
  drawMode: boolean;
  editMode: boolean;
  editable: boolean;
  onToggleComments: () => void;
  onToggleDraw: () => void;
  onToggleEdit: () => void;
};

function ScreenModeButtons({
  active,
  commentMode,
  drawMode,
  editMode,
  editable,
  onToggleComments,
  onToggleDraw,
  onToggleEdit,
}: ModeControlsProps) {
  if (!active) return null;
  return (
    <>
      <button type="button" className={commentMode ? "mode-on" : "mode-off"} onClick={onToggleComments}>
        {commentMode ? "Comment mode on" : "Comment"}
        <Kbd hotkey="C" />
      </button>
      <button
        type="button"
        className={drawMode ? "mode-on" : "mode-off"}
        title="Drag a box over any area and say what is wrong with it; Claude gets the note and a cropped image of the area"
        onClick={onToggleDraw}
      >
        {drawMode ? "Drawing" : "Draw"}
        <Kbd hotkey={drawMode ? "Escape" : "D"} />
      </button>
      {editable && (
        <button
          type="button"
          className={editMode ? "mode-on" : "mode-off"}
          title="Change the text Claude marked editable, in place; Claude gets the exact words"
          onClick={onToggleEdit}
        >
          {editMode ? "Editing" : "Edit"}
          <Kbd hotkey={editMode ? "Escape" : "E"} />
        </button>
      )}
    </>
  );
}

function SentStatus({ busy }: { busy: boolean }) {
  return (
    <span className="sent-note" role="status">
      {busy && (
        <span className="dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      {busy ? "Sent · Claude is working…" : "Sent to Claude"}
    </span>
  );
}

function DesktopInspector({
  inspectorOpen,
  setInspectorOpen,
  preview,
  sent,
  summary,
  carriedFrom,
  offline,
  verdict,
  setVerdict,
  note,
  onNote,
  disabled,
  acceptable,
  onAccept,
  onSend,
}: {
  inspectorOpen: boolean;
  setInspectorOpen: React.Dispatch<React.SetStateAction<boolean>>;
  preview: Props["preview"];
  sent: Props["sent"];
  summary: string;
  carriedFrom: string | null;
  offline: boolean | undefined;
  verdict: Verdict;
  setVerdict: (v: Verdict) => void;
  note: string;
  onNote: (text: string) => void;
  disabled: boolean;
  acceptable: boolean;
  onAccept: Props["onAccept"];
  onSend: () => void;
}) {
  const hotkeys = useAppHotkeys();
  // Two rows, as the board has them: what was picked, then the rest on one line.
  const [lead = summary, ...rest] = summary.split(" · ").filter(Boolean);
  const parts = rest.length ? [lead, rest.join(" · ")] : [lead];
  const chipStatus = preview ? "earlier, read-only" : sent ? "sent" : summary;

  return (
    <aside className="inspector sfoot" aria-label="This screen" data-open={inspectorOpen}>
      <button
        type="button"
        className="insp-chip"
        aria-expanded={inspectorOpen}
        title="Show what you picked on this screen, and Send"
        onClick={() => setInspectorOpen((o) => !o)}
      >
        This screen · {chipStatus}
        {!preview && !sent ? " · Send ›" : ""}
      </button>
      <div className="insp-body">
        <div className="insp-title">This screen</div>
        {preview ? (
          <div className="insp-row">Earlier screen · read-only, nothing here reaches Claude</div>
        ) : (
          <ul className="insp-rows">
            {parts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {carriedFrom && !preview && !sent && (
          <div
            className="carried"
            title="Your picks and comments on the earlier version were put back here; change or remove what no longer applies"
          >
            ↳ from {carriedFrom}
          </div>
        )}
        {preview ? (
          <div className="send-area">
            <button type="button" className="send" onClick={preview.onExit}>
              {preview.exitLabel}
            </button>
          </div>
        ) : sent ? (
          <SentStatus busy={sent.busy} />
        ) : (
          <div className="send-area">
            {offline && <div className="insp-row">Send waits for the connection; your picks are kept.</div>}
            <textarea
              className="screen-note"
              aria-label="Message for the whole screen"
              placeholder={NOTE_PLACEHOLDERS[verdict]}
              rows={3}
              value={note}
              maxLength={CAPS.message}
              disabled={disabled}
              onChange={(e) => onNote(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, as the one-line note did; Shift+Enter starts a new line.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !disabled && !offline) {
                  e.preventDefault();
                  onSend();
                }
              }}
            />
            <SegmentedControl
              className="verdict-seg"
              aria-label="Your answer"
              title="Decide now, or tell Claude to leave this open"
              value={verdict}
              disabled={disabled}
              onValueChange={(next) => {
                const v = VERDICTS.find((o) => o.value === next);
                if (v) setVerdict(v.value);
              }}
            >
              {VERDICTS.map((v) => (
                <SegmentedControlItem
                  key={v.value}
                  value={v.value}
                  className={verdict === v.value ? "mode-on" : "mode-off"}
                  title={v.title}
                >
                  {v.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {acceptable && onAccept && verdict === "decide" && (
              <button
                type="button"
                className="accept"
                title="Pick what Claude recommended and send it as is"
                onClick={onAccept}
                disabled={disabled || offline}
              >
                Accept recommended
                <Kbd hotkey={ACCEPT_KEY} />
              </button>
            )}
            <button type="button" className="send" onClick={onSend} disabled={disabled || offline}>
              Send to Claude
              <Kbd hotkey={hotkeys["screen.send"]} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function PhoneScreenFooter({
  preview,
  sent,
  summary,
  verdict,
  setVerdict,
  note,
  onNote,
  disabled,
  acceptable,
  onAccept,
  onSend,
}: {
  preview: Props["preview"];
  sent: Props["sent"];
  summary: string;
  verdict: Verdict;
  setVerdict: (v: Verdict) => void;
  note: string;
  onNote: (text: string) => void;
  disabled: boolean;
  acceptable: boolean;
  onAccept: Props["onAccept"];
  onSend: () => void;
}) {
  const hotkeys = useAppHotkeys();
  return (
    <div className="sfoot">
      <span>{preview ? "Earlier screen · read-only, nothing here reaches Claude" : summary}</span>
      {preview ? (
        <button type="button" className="send" onClick={preview.onExit}>
          {preview.exitLabel}
        </button>
      ) : sent ? (
        <SentStatus busy={sent.busy} />
      ) : (
        <>
          <input
            className="screen-note"
            aria-label="Message for the whole screen"
            placeholder={NOTE_PLACEHOLDERS[verdict]}
            value={note}
            maxLength={CAPS.message}
            disabled={disabled}
            onChange={(e) => onNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && !disabled) {
                e.preventDefault();
                onSend();
              }
            }}
          />
          <select
            className="verdict"
            aria-label="Your answer"
            title="Decide now, or tell Claude to leave this open"
            value={verdict}
            disabled={disabled}
            onChange={(e) => setVerdict(e.target.value as Verdict)}
          >
            <option value="decide">Decide</option>
            <option value="defer">Defer</option>
            <option value="delegate">Ask someone else</option>
          </select>
          {acceptable && onAccept && verdict === "decide" && (
            <button
              type="button"
              className="accept"
              aria-label="Accept recommended"
              title="Pick what Claude recommended and send it as is"
              onClick={onAccept}
              disabled={disabled}
            >
              Accept rec.
              <Kbd hotkey={ACCEPT_KEY} />
            </button>
          )}
          <button type="button" className="send" aria-label="Send to Claude" onClick={onSend} disabled={disabled}>
            Send
            <Kbd hotkey={hotkeys["screen.send"]} />
          </button>
        </>
      )}
    </div>
  );
}

function DesktopScreenHeader({
  sheet,
  browse,
  steps,
  title,
  file,
  version,
  goTo,
  modes,
  preview,
  sent,
  inbox,
  tokens,
  setToken,
  zoom,
  setZoom,
  layout,
  pickLayout,
  viewWidth,
  setViewWidth,
  dark,
  setDark,
  onCompare,
  onLive,
  maximizeButton,
  exportButton,
  contract,
}: {
  sheet: boolean;
  browse: ScreenBrowse | undefined;
  steps: ReactNode;
  title: string | null;
  file: string;
  version: string;
  goTo: ReactNode;
  modes: ModeControlsProps;
  preview: Props["preview"];
  sent: Props["sent"];
  inbox: ReactNode;
  tokens: ReturnType<typeof useFrameSession>["snap"]["tokens"];
  setToken: (name: string, value: string | null) => void;
  zoom: number;
  setZoom: (z: number) => void;
  layout: OptionsLayout;
  pickLayout: (l: OptionsLayout) => void;
  viewWidth: number | null;
  setViewWidth: (w: number | null) => void;
  dark: boolean;
  setDark: (d: boolean) => void;
  onCompare: Props["onCompare"];
  onLive: Props["onLive"];
  maximizeButton: ReactNode;
  exportButton: ReactNode;
  contract: ReactNode;
}) {
  if (sheet && browse) {
    return (
      <div className="pane-h pane-toolbar">
        <span className="pane-file">{sheetTitle(browse, false)}</span>
        <span className="row pane-actions tools">
          {goTo}
          <button
            type="button"
            className="mode-on"
            aria-pressed="true"
            title="Shrink the sheet back to the strip"
            onClick={() => browse.onSheet(false)}
          >
            ⊟ Strip
            <Kbd hotkey={SHEET_KEY} />
          </button>
        </span>
      </div>
    );
  }
  const hasViewMore = Boolean(onCompare || onLive || maximizeButton || exportButton);
  return (
    <div className="pane-h pane-toolbar">
      {steps}
      {title ? (
        <>
          <span className="pane-title">{title}</span>
          <span className="pane-file">{file}</span>
        </>
      ) : (
        <span className="pane-title pane-file">{file}</span>
      )}
      <span className="pane-ver">{version}</span>
      <span className="row pane-actions tools">
        <ScreenModeButtons {...modes} />
        {!preview && inbox}
        {!preview && tokens.length > 0 && !sent && <TokensPanel tokens={tokens} onSet={setToken} />}
        {/* The board's stage has nothing floating over the screen: how it is shown sits behind View. */}
        {!preview && (
          <AppPopover
            trigger={<>View{zoom !== 1 ? ` · ${Math.round(zoom * 100)}%` : ""}</>}
            triggerClassName="mode-off"
            popupLabel="View"
            className="view-pop"
          >
            <Toolbar className="pane-view view-menu" aria-label="View">
              <OptionsLayouts layout={layout} onLayout={pickLayout} />
              <ViewWidths width={viewWidth} onWidth={setViewWidth} what="screen" />
              <ZoomControl zoom={zoom} onZoom={setZoom} />
              <ToolbarButton
                className={dark ? "mode-on" : "mode-off"}
                aria-pressed={dark}
                title="Look at the screen with its dark theme (the vc-theme-dark class)"
                onClick={() => setDark(!dark)}
              >
                ☾ Dark
              </ToolbarButton>
            </Toolbar>
            {/* The board's header holds only the screen's own tools; Compare and Live sit here, keys unchanged. */}
            {hasViewMore && (
              <div className="view-more">
                {onCompare && (
                  <button
                    type="button"
                    className="mode-off"
                    title="Compare this screen with an earlier one"
                    onClick={onCompare}
                  >
                    ⇆ Compare
                  </button>
                )}
                {onLive && (
                  <button
                    type="button"
                    className="mode-off"
                    title="Your running app, to use and leave notes on"
                    onClick={onLive}
                  >
                    ● Live
                    <Kbd hotkey={LIVE_KEY} />
                  </button>
                )}
                {maximizeButton}
                {exportButton}
              </div>
            )}
          </AppPopover>
        )}
      </span>
      {contract}
    </div>
  );
}

function PhoneScreenHeader({
  sheet,
  browse,
  file,
  steps,
  goTo,
  modes,
  preview,
  inbox,
  onCompare,
  onLive,
  maximizeButton,
  darkButton,
}: {
  sheet: boolean;
  browse: ScreenBrowse | undefined;
  file: string;
  steps: ReactNode;
  goTo: ReactNode;
  modes: ModeControlsProps;
  preview: Props["preview"];
  inbox: ReactNode;
  onCompare: Props["onCompare"];
  onLive: Props["onLive"];
  maximizeButton: ReactNode;
  darkButton: ReactNode;
}) {
  return (
    <div className="pane-h">
      <span className="pane-file">{sheet && browse ? sheetTitle(browse, true) : file}</span>
      {!sheet && steps}
      {sheet && browse ? (
        <span className="row pane-actions">
          {goTo}
          <button
            type="button"
            className="mode-on"
            aria-pressed="true"
            title="Shrink the sheet back to the strip"
            onClick={() => browse.onSheet(false)}
          >
            ⊟ Strip
            <Kbd hotkey={SHEET_KEY} />
          </button>
          {maximizeButton}
        </span>
      ) : (
        <span className="row pane-actions">
          <ScreenModeButtons {...modes} />
          {!preview && inbox}
          {goTo}
          {onCompare && (
            <button
              type="button"
              className="mode-off"
              title="Compare this screen with an earlier one"
              onClick={onCompare}
            >
              ⇆ Compare
            </button>
          )}
          {onLive && (
            <button
              type="button"
              className="mode-off"
              title="Your running app, to use and leave notes on"
              onClick={onLive}
            >
              ● Live
              <Kbd hotkey={LIVE_KEY} />
            </button>
          )}
          {maximizeButton}
          {!preview && darkButton}
        </span>
      )}
    </div>
  );
}

function buildPaneClass(preview: Props["preview"], sent: Props["sent"], sheet: boolean): string {
  const base = preview ? "pane preview" : sent ? "pane sent" : "pane";
  return sheet ? `${base} sheet-open` : base;
}

function buildStageClass(viewWidth: number | null, zoom: number): string {
  return ["frame-stage", viewWidth ? "fixed" : "", zoom !== 1 ? "zoomed" : ""].filter(Boolean).join(" ");
}

function buildFrameStyle(viewWidth: number | null, zoom: number): React.CSSProperties {
  return { ...(viewWidth ? { width: viewWidth, flex: "none" } : {}), ...(zoom !== 1 ? { zoom } : {}) };
}

function formatSummary(frameSummary: string, darkPick: boolean | null): string {
  if (darkPick !== null) return frameSummary;
  return (
    frameSummary
      .split(" · ")
      .filter((p) => p !== "dark")
      .join(" · ") || "Nothing picked yet"
  );
}

function MaximizeButton({
  onMaximize,
  maximized,
}: {
  onMaximize: Props["onMaximize"];
  maximized: boolean | undefined;
}) {
  const hotkeys = useAppHotkeys();
  if (!onMaximize) return null;
  return (
    <button
      type="button"
      className={maximized ? "mode-on" : "mode-off"}
      aria-pressed={Boolean(maximized)}
      title={maximized ? "Bring the chat back" : "Hide the chat so the screen fills the window"}
      onClick={onMaximize}
    >
      {maximized ? "⤡ Restore" : "⤢ Maximize"}
      <Kbd hotkey={hotkeys["layout.maximize"]} />
    </button>
  );
}

function buildCaptionProps(
  nav: ScreenNav | undefined,
  screen: ScreenCard,
  found: ReturnType<typeof topicOf>,
  browse: ScreenBrowse | undefined,
  carriedFrom: string | null,
  isLiveWaiting: boolean,
) {
  return {
    index: nav?.index ?? screen.index,
    total: nav?.total ?? screen.total,
    ...(found ? { name: found.topic.name, version: found.version, versions: found.topic.versions.length } : {}),
    ...(browse ? { strip: { open: browse.stripOpen, onToggle: () => browse.onStrip(!browse.stripOpen) } } : {}),
    ...(carriedFrom && isLiveWaiting ? { carried: carriedFrom } : {}),
  };
}

function DrawToolbar({
  phone,
  drawTool,
  onPick,
}: {
  phone: boolean;
  drawTool: ReturnType<typeof useFrameSession>["snap"]["drawTool"];
  onPick: (t: ReturnType<typeof useFrameSession>["snap"]["drawTool"]) => void;
}) {
  return (
    <Toolbar className={phone ? "pane-view" : "pane-view draw-row"} aria-label={phone ? "View" : "Drawing tools"}>
      <DrawTools tools={TOOL_BUTTONS} value={drawTool} onPick={onPick}>
        <span className="draw-undo" title="Z takes back the last stroke or arrow">
          Z undo
        </span>
      </DrawTools>
    </Toolbar>
  );
}

function DarkModeButton({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={dark ? "mode-on" : "mode-off"}
      aria-pressed={dark}
      title="Look at the screen with its dark theme (the vc-theme-dark class)"
      onClick={onToggle}
    >
      ☾ Dark
    </button>
  );
}

export const ScreenPane = forwardRef<ScreenPaneHandle, Props>(function ScreenPane(
  {
    screen,
    sent,
    disabled,
    onSend,
    onEvent,
    onSelection,
    nav,
    preview,
    hidden,
    draftKey,
    onCompare,
    onLive,
    onMaximize,
    maximized,
    onFrameKey,
    inbox,
    onAccept,
    contract,
    offline,
    exportButton,
  },
  ref,
) {
  const frame = useRef<HTMLIFrameElement>(null);
  /** The scrolling stage: a zoomed fixed-width frame is bigger than it, and Space+drag in the frame pans it once the frame's own page has scrolled as far as it goes. */
  const stage = useRef<HTMLDivElement>(null);
  /** Below 1236px the inspector is a chip until it is opened (a container query hides the rest). */
  const [inspectorOpen, setInspectorOpen] = useState(false);
  /** Below 768px: no view bar (the page is pinch-zoomed), Dark joins the mode row, the footer stacks. */
  const phone = useMediaQuery(PHONE_QUERY);
  // Read through a ref: the handler changes every render, the message listener should not.
  const frameKey = useRef(onFrameKey);
  frameKey.current = onFrameKey;
  /** Viewport preset (null: fit the pane) and theme; they stay as set from one screen to the next. */
  const [viewWidth, setViewWidth] = useState<number | null>(null);
  // Screens wear the app's theme (Mocha or Latte) until ☾ Dark is pressed; after that the press wins.
  const appDark = useMediaQuery("(prefers-color-scheme: dark)");
  /** null follows the app's theme; Settings can make screens open light or dark, and ☾ Dark switches this pane. */
  const [darkPick, setDark] = useState<boolean | null>(themePick);
  const dark = darkPick ?? appDark;
  /**
   * Options one per row, or side by side (each `.options` as a grid of columns), reflowed or scaled.
   * Each screen opens in the layout it asks for (`data-layout`), else the one the user last picked.
   */
  const [layout, setLayout] = useState<OptionsLayout>(savedOptionsLayout);
  /** This screen's own layout request was taken: a reload in place (update_screen) does not undo the user's switch. */
  const askedTaken = useRef(false);
  const pickLayout = (l: OptionsLayout) => {
    setLayout(l);
    saveOptionsLayout(l);
  };
  /** The frame's zoom in this pane (CSS zoom on the iframe); it lays out at the stage width / zoom. */
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** Decide now (the default), defer the decision, or ask someone else to make it. */
  const [verdict, setVerdict] = useState<Verdict>("decide");
  const isLiveWaiting = !preview && !sent;
  /** Set while the screen waits for the user: picks and the note are saved under it and put back after a reload. */
  const drafts = useMemo(
    () => (draftKey && isLiveWaiting ? screenDraftStore(draftKey) : undefined),
    [draftKey, isLiveWaiting],
  );

  type OtherMsg = Parameters<NonNullable<Parameters<typeof useFrameSession>[0]["onOther"]>>[0];
  const handleSelectionMsg = (m: Extract<OtherMsg, { type: "selection" }>) => {
    const r = m.rect;
    const box = frame.current?.getBoundingClientRect();
    if (typeof m.text !== "string" || !m.text || !r || !box || ![r.x, r.y, r.w, r.h].every(num)) {
      onSelection?.(null);
      return;
    }
    const z = zoomRef.current;
    onSelection?.({
      text: m.text.slice(0, QUOTE_MAX),
      x: box.left + (r.x + r.w / 2) * z,
      y: box.top + r.y * z,
      source: "screen",
      file: screen.file,
    });
  };
  const handleLayoutMsg = (value: unknown) => {
    if (!askedTaken.current && isOptionsLayout(value)) setLayout(value);
    askedTaken.current = true;
  };
  const handleFrameKeyMsg = (m: Extract<OtherMsg, { type: "key" }>) => {
    const ev = frameKeyEvent(m);
    if (ev) frameKey.current?.(ev);
  };
  const handleZoomMsg = (dir: unknown) => {
    if (dir === 1 || dir === -1) setZoom((z) => stepZoom(z, dir));
  };
  const handlePanMsg = (dx: unknown, dy: unknown) => {
    if (num(dx) && num(dy)) stage.current?.scrollBy(dx, dy);
  };
  const handleEventMsg = (event: unknown) => {
    if (!preview) onEvent(event);
  };

  const { session, snap } = useFrameSession({
    frame,
    url: screen.url,
    drafts,
    carry: screen.carry,
    // What the frame session does not own: the layout it asks for, keys, the click path and selected text.
    onOther: (m) => {
      switch (m.type) {
        case "layout":
          handleLayoutMsg(m.layout);
          return;
        case "zoom":
          handleZoomMsg(m.dir);
          return;
        case "pan":
          handlePanMsg(m.dx, m.dy);
          return;
        case "key":
          handleFrameKeyMsg(m);
          return;
        case "event":
          handleEventMsg(m.event);
          return;
        case "selection":
          handleSelectionMsg(m);
          return;
      }
    },
  });
  const {
    summary: frameSummary,
    commentMode,
    drawMode,
    editMode,
    drawTool,
    tokens,
    editable,
    acceptable,
    carriedFrom,
    note,
    title,
  } = snap;
  // "dark" is news only when the user pressed ☾ Dark; following the app's own theme isn't something they picked.
  const summary = formatSummary(frameSummary, darkPick);

  // Settings changed a preference: the open screen takes it now, as the next one would.
  useEffect(
    () =>
      onPreferences((changed) => {
        if (changed === "theme") setDark(themePick());
        // A screen that asked for its own layout keeps it.
        else if (!askedTaken.current) setLayout(savedOptionsLayout());
      }),
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: screen.id is the trigger; switching screens resets the pane state.
  useEffect(() => {
    session.reset();
    setVerdict("decide");
    setLayout(savedOptionsLayout());
    askedTaken.current = false;
  }, [screen.id, session]);

  // Claude updated the open screen in place (update_screen): the frame reloads, and its first report
  // puts the saved picks back, as after a page reload.
  const rev = screen.rev ?? 0;
  useEffect(() => {
    if (rev) session.reload();
  }, [rev, session]);

  const post = useCallback((m: ParentMsg) => session.post(m), [session]);

  useImperativeHandle(ref, () => ({
    collect: () => session.collect(),
    note: () => session.snapshot().note.trim(),
    verdict: () => verdict,
    dirty: () => session.dirty(),
    accept: () => session.accept(),
  }));

  const postView = useCallback(
    () => post({ vc: "parent", type: "view", width: viewWidth, dark, ...(layout !== "rows" ? { layout } : {}) }),
    [post, viewWidth, dark, layout],
  );
  // The frame hears the view when it loads (onLoad) and on every change here.
  useEffect(() => postView(), [postView]);
  const setToken = (name: string, value: string | null) => post({ vc: "parent", type: "set-token", name, value });

  const steps = nav ? (
    <ScreenSteps nav={nav} />
  ) : (
    <span>
      screen {screen.index} of {screen.total}
    </span>
  );
  const browse = nav?.browse;
  const found = browse ? topicOf(browse.topics, screen.id) : null;
  const sheet = browse?.sheetOpen === true;
  const goTo = browse && !hidden ? <ScreenFinder browse={browse} /> : null;
  const paneClass = buildPaneClass(preview, sent, sheet);
  const modes: ModeControlsProps = {
    active: isLiveWaiting,
    commentMode,
    drawMode,
    editMode,
    editable,
    onToggleComments: () => session.toggleMode("comment"),
    onToggleDraw: () => session.toggleMode("draw"),
    onToggleEdit: () => session.toggleMode("edit"),
  };
  const screenFrame = (
    <iframe
      ref={frame}
      key={`${screen.id}:${rev}`}
      className="screen-frame"
      title={screen.file}
      src={screen.url}
      style={buildFrameStyle(viewWidth, zoom)}
      onLoad={() => postView()}
    />
  );
  const drawToolbar =
    isLiveWaiting && drawMode ? (
      <DrawToolbar phone={phone} drawTool={drawTool} onPick={(t) => session.pickTool(t)} />
    ) : null;
  const maximizeButton = <MaximizeButton onMaximize={onMaximize} maximized={maximized} />;
  const onNote = (text: string) => session.setNote(text);

  if (!phone) {
    return (
      <div className={paneClass} hidden={hidden}>
        <DesktopScreenHeader
          sheet={sheet}
          browse={browse}
          steps={steps}
          title={title}
          file={screen.file}
          version={found ? ` · v${found.version}` : ""}
          goTo={goTo}
          modes={modes}
          preview={preview}
          sent={sent}
          inbox={inbox}
          tokens={tokens}
          setToken={setToken}
          zoom={zoom}
          setZoom={setZoom}
          layout={layout}
          pickLayout={pickLayout}
          viewWidth={viewWidth}
          setViewWidth={setViewWidth}
          dark={dark}
          setDark={setDark}
          onCompare={onCompare}
          onLive={onLive}
          maximizeButton={maximizeButton}
          exportButton={exportButton}
          contract={contract}
        />
        <ScreenBrowseBand browse={browse} sheet={sheet} stripOpen={!sheet} current={screen.id} finder={goTo} />
        {drawToolbar}
        <div className="stage-wrap">
          <div ref={stage} className={buildStageClass(viewWidth, zoom)}>
            {screenFrame}
          </div>
          <DesktopInspector
            inspectorOpen={inspectorOpen}
            setInspectorOpen={setInspectorOpen}
            preview={preview}
            sent={sent}
            summary={summary}
            carriedFrom={carriedFrom}
            offline={offline}
            verdict={verdict}
            setVerdict={setVerdict}
            note={note}
            onNote={onNote}
            disabled={disabled}
            acceptable={acceptable}
            onAccept={onAccept}
            onSend={onSend}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={paneClass} hidden={hidden}>
      <PhoneScreenHeader
        sheet={sheet}
        browse={browse}
        file={screen.file}
        steps={steps}
        goTo={goTo}
        modes={modes}
        preview={preview}
        inbox={inbox}
        onCompare={onCompare}
        onLive={onLive}
        maximizeButton={maximizeButton}
        darkButton={<DarkModeButton dark={dark} onToggle={() => setDark(!dark)} />}
      />
      <ScreenBrowseBand
        browse={browse}
        sheet={sheet}
        stripOpen={Boolean(browse?.stripOpen && !sheet)}
        current={screen.id}
      />
      {drawToolbar}
      <div className={buildStageClass(viewWidth, 1)}>
        <FrameCaption {...buildCaptionProps(nav, screen, found, browse, carriedFrom, isLiveWaiting)} />
        {screenFrame}
      </div>
      <PhoneScreenFooter
        preview={preview}
        sent={sent}
        summary={summary}
        verdict={verdict}
        setVerdict={setVerdict}
        note={note}
        onNote={onNote}
        disabled={disabled}
        acceptable={acceptable}
        onAccept={onAccept}
        onSend={onSend}
      />
    </div>
  );
});

function ScreenBrowseBand({
  browse,
  sheet,
  stripOpen,
  current,
  finder,
}: {
  browse: ScreenBrowse | undefined;
  sheet: boolean;
  stripOpen: boolean;
  current: string;
  finder?: ReactNode;
}) {
  if (!browse) return null;
  if (sheet) return <ContactSheet browse={browse} current={current} />;
  if (stripOpen) return <ContactStrip browse={browse} current={current} finder={finder} />;
  return null;
}
