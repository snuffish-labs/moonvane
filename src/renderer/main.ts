// Klådler's renderer (plan 0d4b). It owns the window's session (0d4c1) and, for now, shows it with vc's session view;
// Klådler's own chat and cards replace parts of that view in 0d4c2 and 0d4c3.

import { createSession, mountSessionView } from "visual-companion/session-view";

const root = document.getElementById("root");
if (!root) throw new Error("Klådler's page has no #root");
const session = createSession();
session.open();
mountSessionView(root, session);
