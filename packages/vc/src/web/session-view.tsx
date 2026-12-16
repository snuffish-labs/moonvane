import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import type { ChatSlot } from "./chat-slot";
import { Session } from "./state/session";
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

/** A window's session: Klådler's renderer makes and opens it, and owns it for the window's life (plan 0d4c1). */
export function createSession(): Session {
  return new Session();
}

/**
 * vc's session view (chat, cards and panes) rendered into `el`: vc's own page mounts it, and so does Klådler's
 * renderer (plan 0d4b), which imports it as `visual-companion/session-view` and passes the window's `session` and
 * its own chat column (`chat`, plan 0d4c2c2).
 */
export function mountSessionView(el: HTMLElement, session?: Session, chat?: ChatSlot): void {
  // Before the first render, so a touch screen never paints the fine density first.
  initPointer();
  createRoot(el).render(
    <StrictMode>
      <App {...(session ? { session } : {})} chat={chat} />
    </StrictMode>,
  );
}
