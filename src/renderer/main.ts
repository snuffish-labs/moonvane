// Klådler's renderer (plan 0d4b). For now it shows one session with vc's session view; Klådler's own chrome, chat and
// cards replace parts of it from 0d4c and step 2 on.

import { mountSessionView } from "visual-companion/session-view";

const root = document.getElementById("root");
if (!root) throw new Error("Klådler's page has no #root");
mountSessionView(root);
