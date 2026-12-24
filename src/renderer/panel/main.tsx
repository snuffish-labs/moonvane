// The menu-bar answer panel's page (plan M2, N3b2): a third entry of MoonVane's renderer build, served as
// app://kladler/panel.html.

import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../ui/fonts.js";
import "../../ui/tokens.css";
import "../../ui/components.css";
import "../chat/chat.css";
import "../chat/proposal.css";
import "./panel-page.css";
import "./panel.css";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { newMentions, type Waiting, waitingBuilds } from "../../shared/cards.js";
import { bridge } from "../bridge.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { nameOf, shortPath, waitingPushes } from "../window/sessions.js";
import { Panel } from "./Panel.js";

function App() {
  const [waiting, setWaiting] = useState<readonly Waiting[]>([]);
  const [comments, setComments] = useState<readonly NewComment[]>([]);
  const [mentions, setMentions] = useState<readonly Discussion[]>([]);
  const [builds, setBuilds] = useState<readonly ExplainedBuild[]>([]);
  const [sessions, setSessions] = useState<readonly SessionInfo[]>([]);
  const [problem, setProblem] = useState("");
  useEffect(() => bridge().needsYou.onQueue(setWaiting), []);
  useEffect(
    () => bridge().pulls.onComments(setComments, (err) => setProblem(`Couldn't read PR comments: ${err.message}`)),
    [],
  );
  useEffect(
    () =>
      bridge().discussions.onChange(
        (read) => setMentions(newMentions(read)),
        (err) => setProblem(`Couldn't read your mentions: ${err.message}`),
      ),
    [],
  );
  useEffect(
    () =>
      bridge().builds.onChange(
        (read) => setBuilds(waitingBuilds(read)),
        (err) => setProblem(`Couldn't read your failed builds: ${err.message}`),
      ),
    [],
  );
  useEffect(() => bridge().sessions(setSessions), []);
  const sessionOf = (id: string) => {
    const info = sessions.find((s) => s.id === id);
    return info ? { name: nameOf(info), cwd: shortPath(info.cwd) } : undefined;
  };
  return (
    <Panel
      waiting={waiting}
      pushes={waitingPushes(sessions)}
      mentions={mentions}
      builds={builds}
      comments={comments}
      sessionOf={sessionOf}
      // The window isn't there to undo in, so the answer leaves now, as a notification's does.
      answer={(item, answer) =>
        bridge()
          .needsYou.answer(
            item.sessionId,
            "surfaceReply" in answer
              ? { type: "surface-reply", id: item.card.id, reply: answer.surfaceReply }
              : { type: "answer", id: item.card.id, answer },
          )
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
      onOpen={(id) => void bridge().needsYou.open(id)}
      problem={problem}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The panel page has no #root");
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary view="The answer panel">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
