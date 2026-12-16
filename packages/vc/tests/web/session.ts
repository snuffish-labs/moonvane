import { afterEach } from "vitest";
import { Session } from "../../src/web/state/session";
import type { Socket } from "../../src/web/state/socket";

type FakeSocket = new () => Socket;

let fake: FakeSocket | null = null;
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

afterEach(() => {
  for (const s of opened.splice(0)) s.close();
  fake = null;
});
