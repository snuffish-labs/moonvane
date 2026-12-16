// Klådler's renderer (plan 0d4b). It owns the window's session (0d4c1) and shows it with vc's session view, with
// Klådler's own chat column in vc's chat slot (0d4c2c2). Klådler's cards replace vc's in 0d4c3.

import { createSession, mountSessionView } from "visual-companion/session-view";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import { ChatColumn } from "./chat/ChatColumn.js";

const root = document.getElementById("root");
if (!root) throw new Error("Klådler's page has no #root");
const session = createSession();
session.open();
mountSessionView(root, session, (props) => <ChatColumn {...props} />);
