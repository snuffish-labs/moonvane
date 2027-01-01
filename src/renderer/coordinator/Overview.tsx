// A coordinator's overview (plan CO3): MoonVane's own view where a session's stage stands, drawn with the surface
// primitives. Its sessions in groups, and the figures of the piece of work.

import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import type { Limits } from "../../shared/limits.js";
import { planReading } from "../../shared/plan-window.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { PlanRings } from "../chat/PlanRings.js";
import { ChatMark } from "../help/ChatMark.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import { usePlans } from "../session/use-plans.js";
import { menuLabel } from "../session-menu/SessionMenu.js";
import { ProgressBar, RowWords } from "../surface/primitives.js";
import { MenuOfSession } from "../window/row-menu.js";
import { counted, nameOf } from "../window/sessions.js";
import { Card } from "./Card.js";
import { emptyWords, groupsOf, inPlan, lineOf, ringOf, sinceWords, startedBy, tokensWords } from "./overview-words.js";
import "./overview.css";

/** How often the title of the last card and the 5-hour window are read against the clock. */
const TICK_MS = 30_000;

interface CoordinatorOverviewProps {
  views: Pick<SessionViews, "subscribe" | "getSnapshot" | "limits">;
  /** The coordinator's session. */
  id: string;
  /** Hide stage and Maximize. */
  tools: ReactNode;
  /** Shows one of its sessions. */
  onOpen: (session: string) => void;
}

export function CoordinatorOverview({ views, id, tools, onOpen }: CoordinatorOverviewProps) {
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  const plans = usePlans(sessions.filter((s) => s.info.startedBy === id).map((s) => s.info.id));
  const coordinator = sessions.find((s) => s.info.id === id);
  if (!coordinator) return null;
  const members = startedBy(sessions, id).map((s) => inPlan(s, plans.get(s.info.id)));
  return (
    <section className="kd-stage" aria-label="Overview">
      <div className="kd-stage-primary">
        <div className="kd-surf kd-coordinator-overview">
          <div className="kd-surf-top">
            <header>
              <div className="kd-coordinator-overview-head">
                <h2 className="kd-surf-title">
                  Overview
                  <ChatMark part="chat.sessions" />
                </h2>
                <div className="kd-surf-header-tools">{tools}</div>
              </div>
              <p className="kd-surf-meta">Built by MoonVane from each session's row, so it costs no tokens</p>
            </header>
          </div>
          {members.length === 0 && <EmptyState scene="sessions" line={emptyWords(coordinator)} />}
          {groupsOf(members).map(({ title, members: its }) => (
            <Card key={title} title={`${title} · ${its.length}`}>
              {its.map((s) => {
                const ring = ringOf(s);
                const plan = plans.get(s.info.id);
                return (
                  <MenuOfSession key={s.info.id} id={s.info.id} className="kd-surf-row" data-clicks="">
                    <button type="button" className="kd-surf-row-main" onClick={() => onOpen(s.info.id)}>
                      <RowWords
                        icon={ring === "working" ? <Spark size={16} /> : <StatusRing state={ring} size={16} />}
                        title={plan?.title ?? nameOf(s.info)}
                        subtitle={lineOf(s, sessions, views.limits, plan)}
                        under={plan && <PlanRings plan={plan} now={ring} />}
                      />
                    </button>
                  </MenuOfSession>
                );
              })}
            </Card>
          ))}
          <PieceOfWork {...{ coordinator, members, now }} all={sessions} limits={views.limits} />
        </div>
      </div>
    </section>
  );
}

/** What the coordinator itself took, how many of its sessions run, and how much of the plan's 5-hour window is used. */
function PieceOfWork(props: {
  coordinator: SessionSnapshot;
  members: readonly SessionSnapshot[];
  all: readonly SessionSnapshot[];
  limits: Limits | null;
  now: number;
}) {
  const { coordinator, members, all, limits, now } = props;
  const { info, usage, settings } = coordinator;
  const window = planReading(
    all.map((s) => s.usage),
    "five_hour",
    now,
  );
  return (
    <Card
      title={sinceWords(
        all.filter((s) => s.info.startedBy === info.id),
        now,
      )}
    >
      <div className="kd-surf-row">
        <div className="kd-surf-row-main">
          <RowWords
            title="Coordinator"
            subtitle={[
              tokensWords(info.tokens ?? 0),
              info.wakes ? counted(info.wakes, "wake") : null,
              settings && menuLabel(settings, usage.model, null),
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </div>
      </div>
      {limits && (
        <div className="kd-surf-progress">
          <ProgressBar
            label="Sessions running"
            value={members.filter((s) => s.ring === "working").length}
            max={limits.sessions}
          />
        </div>
      )}
      {window?.utilization != null && (
        <div className="kd-surf-progress">
          <ProgressBar label="5-hour window, percent" value={Math.round(window.utilization)} max={100} />
        </div>
      )}
    </Card>
  );
}
