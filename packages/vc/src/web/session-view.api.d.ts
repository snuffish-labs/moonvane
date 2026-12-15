// The types Klådler sees for `visual-companion/session-view`. Klådler's stricter tsconfig doesn't check vc's web
// source, so these are its whole view of it; session-view.tsx must keep matching it.
/** A window's connection to its session and the state reduced from it. */
export declare interface Session {
  open(): void;
  close(): void;
}
export declare function createSession(): Session;
export declare function mountSessionView(el: HTMLElement, session: Session): void;
