// The menu-bar answer panel's page (plan M2, N3b2): a third entry of Klådler's renderer build, served as
// app://kladler/panel.html.

import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../ui/fonts.js";
import "../../ui/tokens.css";
import "../../ui/components.css";
import "../chat/chat.css";
import "./panel-page.css";
import "./panel.css";
import type { Waiting } from "../../needs-you.js";
import { bridge } from "../bridge.js";
import { Panel } from "./Panel.js";

function App() {
  const [waiting, setWaiting] = useState<readonly Waiting[]>([]);
  const [problem, setProblem] = useState("");
  useEffect(() => bridge().needsYou.onQueue(setWaiting), []);
  return (
    <Panel
      waiting={waiting}
      // The window isn't there to undo in, so the answer leaves now, as a notification's does.
      answer={(item, answer) =>
        bridge()
          .needsYou.answer(item.sessionId, { type: "answer", id: item.card.id, answer })
          .then(
            (sent) => {
              setProblem(sent ? "" : "That card was already answered or closed.");
              return sent;
            },
            (err: unknown) => {
              setProblem(`Not sent: ${err instanceof Error ? err.message : String(err)}`);
              return false;
            },
          )
      }
      onOpen={(cardId) => void bridge().needsYou.open(cardId)}
      problem={problem}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The panel page has no #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
