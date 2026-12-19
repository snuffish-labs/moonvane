import type { AuthState } from "../../shared/protocol";

/** What the bars say once reconnecting has failed a few times in a row; Klådler's window keeps trying. */
export const UNREACHABLE = "Can't reach the session. Klådler keeps trying.";

export type BadgeInfo = { text: string; tone: "ok" | "off" | "bad" };

/** The session's status pill: how Claude Code is signed in, or that the session stopped. */
export function badgeOf(stopped: boolean, auth: AuthState): BadgeInfo {
  if (stopped) return { text: "Stopped", tone: "off" };
  if (auth === "subscription") return { text: "Subscription", tone: "ok" };
  if (auth === "failed") return { text: "Not subscription", tone: "bad" };
  return { text: "Starting…", tone: "off" };
}

export function Badge({ text, tone }: BadgeInfo) {
  return <span className={`badge badge-${tone}`}>{text}</span>;
}

/**
 * The bar above the hand-over page, the one place it shows: inside Klådler the window's own title bar and session menu
 * stand in for it, and on a phone the phone bar does.
 */
export function TopBar(props: {
  context: string;
  auth: AuthState;
  stopped: boolean;
  /** The connecting overlay is up: only the status pill shows. */
  starting?: boolean;
  connected: boolean;
  unreachable?: boolean;
  onShortcuts?: () => void;
  /** Downloads the session as one HTML file; absent before a session exists. */
  onExport?: () => void;
  /** Tooltip after an export: where it was saved, or why it failed. */
  exportNote?: string;
  exporting?: boolean;
}) {
  return (
    <div className="bar">
      <span className="bar-title">Visual Companion</span>
      <span className="bar-context" title={props.context}>
        {props.context}
      </span>
      <Badge {...badgeOf(props.stopped, props.auth)} />
      {!props.connected && !props.stopped && (
        <span className="conn">{props.unreachable ? UNREACHABLE : "Reconnecting…"}</span>
      )}
      <span className="spacer" />
      {props.onExport && !props.starting && (
        <button
          type="button"
          className="btn-ghost"
          onClick={props.onExport}
          disabled={props.exporting}
          title={
            props.exportNote ??
            "Save every screen, your picks, comments, scores and contracts as one HTML file to share"
          }
        >
          {props.exporting ? "⇩ Exporting…" : "⇩ Export"}
        </button>
      )}
      {props.onShortcuts && !props.starting && (
        <button
          type="button"
          className="btn-ghost btn-shortcuts"
          onClick={props.onShortcuts}
          aria-label="Keyboard shortcuts"
          title="Change the session's keys"
        >
          ⌨
        </button>
      )}
    </div>
  );
}
