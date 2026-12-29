// Every subagent of the session as a row in the pane beside the chat (board SG-agents): what it does now, what it came
// to or why it failed, and under it the ones it started itself.

import type { Card, SubagentInfo } from "@moonvane/core/protocol";
import type { ReactNode } from "react";
import { appIn, wantsTo } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { AGENT_STATUS } from "../surface/agent-status.js";
import { agentMenu, agentTitle, lastTool, taskOf } from "./agents.js";
import { commentPreview, openingResult } from "./markdown-profiles.js";
import { shortName, timeOf } from "./turn.js";

/** An agent with a card waits for the user, whatever else it does. */
export type Waits = ReadonlyMap<string, Card>;

type Node = { agent: SubagentInfo; under: Node[] };

/** Waiting first, then at work, then ended; an agent goes as early as the most urgent one under it. */
function rankOf({ agent, under }: Node, waits: Waits): number {
  const own = waits.has(agent.id) ? 0 : agent.status === "running" ? 1 : 2;
  return Math.min(own, ...under.map((n) => rankOf(n, waits)));
}

/** The agents under the one that started them, the newest first where they are as urgent. */
export function agentTree(list: readonly SubagentInfo[], waits: Waits): Node[] {
  const known = new Set(list.map((a) => a.id));
  const newest = [...list].reverse();
  const under = (parent: string | null): Node[] =>
    newest
      .filter((a) => (a.parentId !== null && known.has(a.parentId) ? a.parentId : null) === parent)
      .map((agent) => ({ agent, under: under(agent.id) }))
      .sort((a, b) => rankOf(a, waits) - rankOf(b, waits));
  return under(null);
}

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

/** What an agent's card asks of the user. */
function wantOf(card: Card): string {
  if (card.kind !== "approval") return "has a question";
  if (card.change) return `wants to edit ${fileName(card.change.path)}`;
  return card.tool === "Bash"
    ? "wants to run a command"
    : `wants to ${wantsTo(card.tool, appIn(card) ?? shortName(card.tool))}`;
}

/** The second line of a row, and how it looks. */
function saidBy(
  agent: SubagentInfo,
  card: Card | undefined,
  front: Card | undefined,
): { text: string; look?: "waiting" | "failed" | "tool" } {
  if (card)
    return {
      text: `${card === front ? "Waits for you" : "Waits behind the card in the chat"}: ${wantOf(card)}`,
      look: "waiting",
    };
  if (agent.status === "running") {
    const tool = lastTool(agent);
    return tool ? { text: tool, look: "tool" } : { text: "Starting" };
  }
  const { word } = AGENT_STATUS[agent.status];
  const came = agent.result ?? agent.summary ?? "";
  const text = openingResult(came) ?? (commentPreview(came) || word);
  return agent.status === "failed" ? { text, look: "failed" } : { text };
}

/** On a surface's section a failed agent has the idle ring; here it has the error's. */
const ringOf = (agent: SubagentInfo, waiting: boolean): RingState =>
  waiting ? "waiting" : agent.status === "failed" ? "error" : AGENT_STATUS[agent.status].ring;

export function AgentList(props: {
  nodes: Node[];
  waits: Waits;
  /** The one card the chat shows, which Review goes to. */
  front: Card | undefined;
  now: number;
  stop: ((id: string) => void) | undefined;
  onOpen: (id: string) => void;
  onReview: () => void;
}): ReactNode {
  const { nodes, waits, front, now, stop, onOpen, onReview } = props;
  return (
    <ul className="kd-agents-list">
      {nodes.map(({ agent, under }) => {
        const card = waits.get(agent.id);
        const { text, look } = saidBy(agent, card, front);
        return (
          <li key={agent.id}>
            <ContextMenu
              className="kd-agents-row"
              top={{ kind: "none", label: agentTitle(agent) }}
              groups={agentMenu(agent, { label: "Open", onSelect: () => onOpen(agent.id) }, stop)}
            >
              <StatusRing state={ringOf(agent, card !== undefined)} size={14} />
              <button type="button" className="kd-agents-open" data-agent={agent.id} onClick={() => onOpen(agent.id)}>
                <span className="kd-agents-name">{taskOf(agent)}</span>
                <span className="kd-agents-said" data-look={look}>
                  {text}
                </span>
              </button>
              <span className="kd-agents-time">{timeOf(agent, now)}</span>
              {card && card === front ? (
                <Button variant="secondary" aria-label={`Review ${taskOf(agent)}`} kbd="↵" onClick={onReview}>
                  Review
                </Button>
              ) : (
                stop &&
                agent.status === "running" && (
                  <Button variant="quiet" aria-label={`Stop ${agentTitle(agent)}`} onClick={() => stop(agent.id)}>
                    Stop
                  </Button>
                )
              )}
            </ContextMenu>
            {under.length > 0 && <AgentList {...props} nodes={under} />}
          </li>
        );
      })}
    </ul>
  );
}
