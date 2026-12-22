import type { SubagentInfo } from "@moonvane/core/protocol";
import { useContext } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { modKey } from "../keys.js";
import { AgentsContext, agentMenu, agentTitle, lastTool, type SessionAgents, useNow } from "./agents.js";
import { openingResult } from "./markdown-profiles.js";
import { useArrival } from "./motion.js";
import { Mark, More, RowCells } from "./Receipt.js";
import { elapsed, type ToolStatus } from "./turn.js";
import { atMostSix, type Row } from "./turn-steps.js";

const mac = navigator.userAgent.includes("Macintosh");

/** An agent has its own ending, whatever ended the turn that asked it. */
type AgentStatus = Exclude<ToolStatus, "unfinished">;
const STATUS: Record<SubagentInfo["status"], AgentStatus> = {
  running: "running",
  completed: "done",
  failed: "error",
  stopped: "idle",
};
const WORD: Record<AgentStatus, string> = { running: "running", done: "done", error: "failed", idle: "stopped" };

/** What the agent does now, or came back with where that is one short paragraph; the panel has the rest. */
function saidBy(agent: SubagentInfo): string | null {
  if (agent.status === "running") return lastTool(agent);
  return openingResult(agent.result ?? agent.summary ?? "");
}

/** One agent: what it was asked and what it does or came to, which open the panel on it; its time, and Stop. */
function AgentCells({ row, agent, agents }: { row: Row; agent: SubagentInfo; agents: SessionAgents }) {
  const running = agent.status === "running";
  const now = useNow(running);
  const asking = running && agents.asking.has(agent.id);
  const status = STATUS[agent.status];
  const said = asking ? "Waiting for you" : saidBy(agent);
  const { stop } = agents;
  return (
    <ContextMenu
      className="kd-asked"
      top={{ kind: "none", label: agentTitle(agent) }}
      groups={agentMenu(agent, { label: "Open", onSelect: () => agents.open(agent.id) }, stop)}
    >
      {asking ? <StatusRing state="waiting" size={12} /> : <Mark status={status} />}
      <button type="button" className="kd-asked-open" onClick={() => agents.open(agent.id)}>
        <span className="kd-sr-only">{WORD[status]}: </span>
        <span>{row.label}</span>
        {said && (
          // The chat reads its changes out: a wait and a result are worth hearing, each tool call isn't.
          <span
            className={running && !asking ? "kd-asked-now" : undefined}
            aria-live={running && !asking ? "off" : undefined}
          >
            {said}
          </span>
        )}
      </button>
      {running && stop && (
        <Button variant="quiet" aria-label={`Stop ${agentTitle(agent)}`} onClick={() => stop(agent.id)}>
          Stop
        </Button>
      )}
      <span className="kd-receipt-aside" aria-live="off">
        {elapsed(Math.max(0, Math.floor(((agent.endedAt ?? now) - agent.startedAt) / 1000)))}
      </span>
    </ContextMenu>
  );
}

/** One `<li>` for the call and then its agent, so the row arrives once, though the agent is known a moment later. */
function AskedRow({ row, agent, agents }: { row: Row; agent: SubagentInfo | undefined; agents: SessionAgents | null }) {
  const ref = useArrival<HTMLLIElement>("step");
  if (!agent || !agents) {
    return (
      <li ref={ref} className="kd-receipt-row">
        <RowCells row={row} marked />
      </li>
    );
  }
  return (
    <li ref={ref}>
      <AgentCells row={row} agent={agent} agents={agents} />
    </li>
  );
}

/**
 * The receipt's subagents. An agent that runs beside the turn goes on after its call has ended, so a row says how the
 * agent does; one the session no longer knows, as in a chat reopened from History, says how its call went.
 */
export function AskedRows({ rows, onMore }: { rows: readonly Row[]; onMore: () => void }) {
  const agents = useContext(AgentsContext);
  const agentOf = (row: Row) => agents?.list.find((s) => s.toolUseId === row.key);
  const all = rows.map((row) => {
    const agent = agentOf(row);
    if (!agent) return row;
    return { ...row, status: STATUS[agent.status], failed: agent.status === "failed" ? 1 : 0 };
  });
  const { rows: shown, more } = atMostSix(all);
  const newest = shown.findLast((row) => agentOf(row)?.status === "running");
  const running = newest && agentOf(newest);
  return (
    <>
      <ul>
        {shown.map((row) => (
          <AskedRow key={row.key} row={row} agent={agentOf(row)} agents={agents} />
        ))}
      </ul>
      {more > 0 && <More n={more} onOpen={onMore} />}
      {agents && running && (
        <Button variant="quiet" kbd={modKey(mac, "A", true)} onClick={() => agents.open(running.id)}>
          Subagents
        </Button>
      )}
    </>
  );
}
