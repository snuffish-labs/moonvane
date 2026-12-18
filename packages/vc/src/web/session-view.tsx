import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import type { ChatSlot, StartingSlot } from "./chat-slot";
import { Session } from "./state/session";
import { dialSession } from "./state/socket";
import { initPointer } from "./state/pointer";
import "@ui-sdk/core/web.css";
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/600.css";
import "@fontsource/figtree/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
// Klådler's Mocka tokens: one source for the role values, so vc's panes and Klådler's own views match.
import "../../../../src/ui/tokens.css";
import "./styles/app.css";

// Klådler's `?` sheet lists the session's keys beside its own (plan M2 S4).
export { sessionShortcuts } from "./chrome/Hotkeys";

/** A window's session: Klådler's renderer makes and opens it, and owns it for the window's life (plan 0d4c1). */
export function createSession(id?: string): Session {
  return new Session(() => dialSession(id));
}

/**
 * vc's session view (cards and panes) rendered into `el` by Klådler's renderer (plan 0d4b), which imports it as
 * `visual-companion/session-view` and passes the window's `session` and its own chat column (`chat`, plan 0d4c2c2).
 * Klådler keeps one per session and shows one (plan 3b4): `show(false)` keeps the view, its screens and Live loaded,
 * but turns its page-wide hotkeys and alerts off. `backToCli()` opens Back to CLI's confirmation, as the view's ⇧⌘E does,
 * for Klådler's session menu.
 */
export function mountSessionView(
  el: HTMLElement,
  session: Session,
  chat: ChatSlot,
  starting: StartingSlot,
): { show(visible: boolean): void; backToCli(): void; unmount(): void } {
  // Before the first render, so a touch screen never paints the fine density first.
  initPointer();
  const root = createRoot(el);
  let visible = true;
  // A new number for each ask, so the view opens the confirmation once per ask, not on every render.
  let backAsked = 0;
  const render = () =>
    root.render(
      <StrictMode>
        <App session={session} chat={chat} starting={starting} visible={visible} backAsked={backAsked} />
      </StrictMode>,
    );
  render();
  return {
    show: (next) => {
      if (next === visible) return;
      visible = next;
      render();
    },
    backToCli: () => {
      // As ⇧⌘E, which is off for these: the caller shows why rather than a menu item that does nothing.
      const { state } = session.getSnapshot();
      if (state.handover) throw new Error("The session was already handed over");
      if (state.stopped) throw new Error("The session has stopped");
      backAsked += 1;
      render();
    },
    unmount: () => root.unmount(),
  };
}
