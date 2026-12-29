// Typed window event bus for palette (⌘K) and command line (:) actions targeting the active session's DSL surface.

export const SURFACE_COMMAND = "kd-surface-command";

export type SurfaceCommand =
  | { kind: "toggle-stage" }
  | { kind: "show-stage" }
  | { kind: "toggle-app" }
  | { kind: "show-app" }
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

/** Dispatches a surface command to the active session view / active stage surface. */
export function dispatchSurfaceCommand(command: SurfaceCommand, sessionId?: string | null): void {
  if (typeof window === "undefined") return;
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
