import { afterEach } from "vitest";
import type { ChatSlot, ChatSlotProps, StartingSlot } from "../../src/web/chat-slot";
import { Session } from "../../src/web/state/session";
import type { Socket } from "../../src/web/state/socket";

type FakeSocket = new () => Socket;

let fake: FakeSocket | null = null;
let slot: ChatSlotProps | null = null;
const opened: Session[] = [];

/** A socket that never opens: the session stays connecting, as before the window's port arrives. */
function quiet(): Socket {
  return { readyState: 0, send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null };
}

/** The fake socket the next test sessions dial, one new instance per connect (as the window's port is). */
export function stubSocket(socket: unknown): void {
  fake = socket as FakeSocket;
}

/** An opened session for the view, dialling the stubbed socket, or a quiet one when the test stubs none. */
export function testSession(): Session {
  const session = new Session(() => (fake ? new fake() : quiet()));
  session.open();
  opened.push(session);
  return session;
}

/**
 * A stand-in for Klådler's chat column: it draws nothing, and keeps the props vc's view last handed it, for
 * `chatProps()`. Klådler's own tests cover the column itself.
 */
export const testChat: ChatSlot = (props) => {
  slot = props;
  return null;
};

/** What vc's view last handed the chat column: what it sends, its draft, cards and rewind. */
export function chatProps(): ChatSlotProps {
  if (!slot) throw new Error("The chat column has not rendered yet: the session has had no hello.");
  return slot;
}

afterEach(() => {
  for (const s of opened.splice(0)) s.close();
  fake = null;
  slot = null;
});

/** Klådler's starting state, as plain text: what it is, the context, then each check that is done, and the error. */
export const testStarting: StartingSlot = ({ failed, ready, context, connected, projectSettings, error }) => (
  <p className="test-starting">
    {[
      failed ? "Didn't start" : ready ? "Ready" : "Starting",
      context,
      connected && "connected",
      projectSettings !== null && (projectSettings ? "project settings" : "user settings"),
      error,
    ]
      .filter(Boolean)
      .join(" · ")}
  </p>
);
