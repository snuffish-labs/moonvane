// Typed window event bus for palette (⌘K) and command line (:) actions targeting the active session's DSL surface.

export const SURFACE_COMMAND = "kd-surface-command";

export type SurfaceCommand =
  | { kind: "toggle-stage" }
  | { kind: "show-stage" }
  | { kind: "toggle-app" }
  | { kind: "show-app" }
  | { kind: "toggle-templates"; filter?: string }
  | { kind: "show-templates"; filter?: string }
  | { kind: "toggle-terminal" }
  | { kind: "show-terminal" }
  | { kind: "maximize-stage" }
  | { kind: "next-surface" }
  | { kind: "show-surface"; id: string }
  | { kind: "pin" }
  | { kind: "unpin" }
  | { kind: "toggle-comment" }
  | { kind: "cycle-rev-view" }
  | { kind: "accept-recommended" }
  | { kind: "copy-reply" };

export type SurfaceCommandDetail = {
  command: SurfaceCommand;
  sessionId?: string | null | undefined;
};

/** The sessions whose view is drawn, and the last command that opened something in one whose view wasn't yet. */
const drawn = new Set<string>();
let early: { command: SurfaceCommand; sessionId: string } | null = null;

const OPENS: readonly SurfaceCommand["kind"][] = [
  "toggle-app",
  "show-app",
  "toggle-templates",
  "show-templates",
  "toggle-terminal",
  "show-terminal",
];

/** Dispatches a surface command to the active session view / active stage surface. */
export function dispatchSurfaceCommand(command: SurfaceCommand, sessionId?: string | null): void {
  if (typeof window === "undefined") return;
  if (sessionId && OPENS.includes(command.kind) && !drawn.has(sessionId)) early = { command, sessionId };
  window.dispatchEvent(new CustomEvent<SurfaceCommandDetail>(SURFACE_COMMAND, { detail: { command, sessionId } }));
}

/** Subscribes to surface commands matching `sessionId` (or unscoped broadcasts when `detail.sessionId` is absent). */
export function onSurfaceCommand(
  sessionId: string | null | undefined,
  handler: (command: SurfaceCommand) => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<SurfaceCommandDetail>).detail;
    if (!detail?.command) return;
    if (detail.sessionId && sessionId && detail.sessionId !== sessionId) return;
    handler(detail.command);
  };
  window.addEventListener(SURFACE_COMMAND, listener);
  return () => window.removeEventListener(SURFACE_COMMAND, listener);
}

/**
 * As `onSurfaceCommand`, for the session's own view. The window takes keys before the view's code has loaded, so what
 * was pressed before that opens now.
 */
export function onSessionCommand(sessionId: string, handler: (command: SurfaceCommand) => void): () => void {
  drawn.add(sessionId);
  const off = onSurfaceCommand(sessionId, handler);
  if (early?.sessionId === sessionId) {
    const { command } = early;
    early = null;
    handler(command);
  }
  return () => {
    drawn.delete(sessionId);
    off();
  };
}
