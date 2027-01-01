// The sessions' views in the window's main area, each in a box of its own that never moves to another place in the
// page: moved, it would lose its scroll and its focus, and a frame in it would load again.

import { type CSSProperties, type ReactNode, type RefObject, useEffect, useEffectEvent, useState } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import type { ReviewPull, SessionInfo } from "../../main/sessions/sessions.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { InViewContext } from "../chat/session-in-view.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { HelpedChat } from "../help/ChatMark.js";
import type { Land } from "../window/route.js";
import type { WorkspaceEntry } from "../window/Window.js";
import type { SessionSnapshot, SessionViews } from "./session-views.js";
import type { SessionActs, WindowSession } from "./WindowSession.js";

/** The sessions of the list that were shown, in the order they were first shown; one that leaves the list is gone. */
function useOpened(drawn: readonly string[], sessions: readonly SessionSnapshot[]): readonly SessionInfo[] {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const infos = new Map(sessions.map(({ info }) => [info.id, info]));
  const now = [...new Set([...opened, ...drawn])].flatMap((id) => infos.get(id) ?? []);
  if (now.length !== opened.length || now.some(({ id }, i) => id !== opened[i])) setOpened(now.map(({ id }) => id));
  return now;
}

/**
 * The view a session is drawn with, loaded once one is `wanted`, so home paints without it. Not with `lazy`, since
 * React then holds the first session back until its empty place has stood for 300 ms.
 */
function useWindowSession(wanted: boolean): typeof WindowSession | null {
  const [view, setView] = useState<typeof WindowSession | null>(null);
  useEffect(() => {
    if (wanted) void import("./WindowSession.js").then((m) => setView(() => m.WindowSession));
  }, [wanted]);
  return view;
}

/** Hears the key of the message box while the shown session's view still loads, which would hear it itself: at launch. */
function useEarlyKey(waits: string | null, onMessage: (id: string) => void): void {
  const toMessage = useEffectEvent(onMessage);
  useEffect(() => {
    if (waits === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || sheetOpen() || !isKey(e, "session.message")) return;
      e.preventDefault();
      toMessage(waits);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [waits]);
}

/**
 * Every session's view, from the first time it is shown until the session leaves the list, hidden behind the shown one:
 * switching keeps its scroll, its surfaces and a half-written message. In a workspace laid out in panes (WS3) every
 * pane's session is drawn in its pane's place, and all but the shown one are quiet: they take no keys.
 */
export function SessionBoxes(props: {
  views: SessionViews;
  sessions: readonly SessionSnapshot[];
  plans: ReadonlyMap<string, PlanView>;
  shown: string | null;
  /** Another view stands over the shown session, such as its Review tab, so none of these takes the window's keys. */
  covered: boolean;
  /** The shown session's workspace, laid out in panes; null when it shows alone. */
  stage: WorkspaceEntry | null;
  acts: RefObject<SessionActs>;
  /** What the shown one does once it has drawn. */
  land: Land | null;
  /** A review session's view, which is the review of its pull request (RS2). */
  review: (info: SessionInfo, pull: ReviewPull) => ReactNode;
  /** Goes to the message box of a session. */
  onMessage: (id: string) => void;
}) {
  const { views, sessions, plans, shown, covered, stage, acts, land, review, onMessage } = props;
  const places = new Map(stage?.panes.map((p) => [p.active.id, p]));
  const opened = useOpened(shown === null || covered ? [] : [...places.keys(), shown], sessions);
  // Also while covered: its Review and a coordinator's tabs are parts of the session, so you haven't left it.
  const inView = new Set(shown === null ? [] : [...places.keys(), shown]);
  const View = useWindowSession(opened.some((info) => !info.pull));
  // A pull request's review has a view of its own, and hears the key itself.
  const loads = View === null && !covered && opened.some(({ id, pull }) => id === shown && !pull);
  useEarlyKey(loads ? shown : null, onMessage);
  return (
    <div className="kd-window-stage" data-split={stage !== null || undefined}>
      {opened.map((info) => {
        const { id } = info;
        const at = places.get(id);
        const front = id === shown;
        const keys = front && !covered;
        return (
          <div
            key={id}
            className="kd-window-stage"
            data-session={id}
            hidden={!front && !at}
            data-quiet={(!front && at !== undefined) || undefined}
            style={at && ({ "--pane-x": at.x, "--pane-y": at.y, "--pane-w": at.w, "--pane-h": at.h } as CSSProperties)}
          >
            <ErrorBoundary view={info.pull ? `Review of !${info.pull.id}` : "This session"}>
              {info.pull
                ? review(info, info.pull)
                : View && (
                    <InViewContext.Provider value={inView.has(id)}>
                      <HelpedChat.Provider value={keys}>
                        <View
                          views={views}
                          info={info}
                          plan={plans.get(id) ?? null}
                          visible={keys}
                          acts={acts}
                          land={keys ? land : null}
                        />
                      </HelpedChat.Provider>
                    </InViewContext.Provider>
                  )}
            </ErrorBoundary>
          </div>
        );
      })}
    </div>
  );
}
