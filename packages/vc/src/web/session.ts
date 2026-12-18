import { Session } from "./state/session";
import { dialSession } from "./state/socket";

/** A window's session: Klådler's renderer makes and opens it, and owns it for the window's life (plan 0d4c1). */
export function createSession(id?: string): Session {
  return new Session(() => dialSession(id));
}
