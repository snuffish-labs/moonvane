// The menu-bar answer panel's page (plan M2, N3b2): a third entry of MoonVane's renderer build, served as
// app://kladler/panel.html.

import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { errorText } from "../error-text.js";
import "../../ui/fonts.js";
import "../../ui/tokens.css";
import "../../ui/components.css";
import "../chat/chat.css";
import "../chat/proposal.css";
import "./panel-page.css";
import "./panel.css";
import type { PlanView } from "../../main/plans/plans.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { counted, type Entry } from "../../shared/cards.js";
import { bridge } from "../bridge.js";

import { ErrorBoundary } from "../ErrorBoundary.js";
import { nameOf, shortPath } from "../window/sessions.js";

import { Panel } from "./Panel.js";

function App() {
  const [queue, setQueue] = useState<readonly Entry[]>([]);
  const [sessions, setSessions] = useState<readonly SessionInfo[]>([]);
  const [plans, setPlans] = useState<ReadonlyMap<string, PlanView>>(new Map());
  const [problem, setProblem] = useState("");
  useEffect(() => bridge().needsYou.onQueue(setQueue), []);
  useEffect(() => bridge().sessions(setSessions), []);
  const idsKey = sessions
    .map((s) => s.id)
    .sort()
    .join(" ");
  useEffect(() => {
    const watched = idsKey === "" ? [] : idsKey.split(" ");
    const stops = watched.map((id) =>
      bridge().plan.watch(id, (view) =>
        setPlans((now) => {
          const next = new Map(now);
          if (view) next.set(id, view);
          else next.delete(id);
          return next;
        }),
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [idsKey]);
  const sessionOf = (id: string) => {
    const info = sessions.find((s) => s.id === id);
    if (!info) return undefined;
    const plan = plans.get(id);
    return {
      name: plan ? (plan.title ?? plan.file) : nameOf(info),
      cwd: shortPath(info.cwd),
      inPlan: plan !== undefined,
    };
  };
  return (
    <Panel
      waiting={counted(queue)}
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
              setProblem(`Not sent: ${errorText(err)}`);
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
