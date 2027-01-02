// What the context meter opens (plan CX1, board CX-open): every part that fills the context, with its size. It loads when
// the popover first opens.

import type { ContextParts, UsageInfo } from "@moonvane/core/protocol";
import type { CSSProperties } from "react";
import { Button } from "../../ui/components/Button.js";
import { shortName } from "./turn.js";

/** The parts Claude Code loads, in our words; one it adds later keeps its own. */
const NAMES: Record<string, string> = {
  system_tools: "Built-in tools",
  custom_agents: "Agents",
  memory_files: "CLAUDE.md and memory",
};
/** The tools named under what tools gave back; the rest are counted. */
const MOST_TOOLS = 3;

type Part = { tool?: string; name: string; tokens: number; about?: string | null };
const largestFirst = (a: Part, b: Part) => b.tokens - a.tokens;

/** "14.2k", "381k", "1.2M", and "240" under a thousand. */
function size(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 99_950) return `${(tokens / 1000).toFixed(1)}k`;
  if (tokens < 999_500) return `${Math.round(tokens / 1000)}k`;
  return `${(tokens / 1_000_000).toFixed(1)}M`;
}

/** The largest tools by their short names, with the server's where two servers' tools share one. */
function toolsOf(tools: Part[]): Part[] {
  const short = tools.map((t) => shortName(t.name));
  const sorted = tools
    .map((t) => {
      const name = shortName(t.name);
      const shared = short.indexOf(name) !== short.lastIndexOf(name);
      return { ...t, tool: t.name, name, about: (shared && t.name.match(/^mcp__(.+?)__/)?.[1]) || null };
    })
    .filter((t) => t.tokens > 0)
    .sort(largestFirst);
  // One more in its own name takes no more room than counting it.
  if (sorted.length <= MOST_TOOLS + 1) return sorted;
  const others = sorted.slice(MOST_TOOLS);
  const tokens = others.reduce((sum, t) => sum + t.tokens, 0);
  return [...sorted.slice(0, MOST_TOOLS), { name: `${others.length} others`, tokens }];
}

function Row({ part, most, under = false }: { part: Part; most: number; under?: boolean }) {
  return (
    <li className="kd-context-part" data-under={under || undefined}>
      <span className="kd-context-part-name">
        {part.name}
        {part.about && <span className="kd-context-about"> · {part.about}</span>}
      </span>
      <span className="kd-context-size">{size(part.tokens)}</span>
      {!under && (
        <span className="kd-context-share" style={{ "--used": `${(part.tokens / most) * 100}%` } as CSSProperties} />
      )}
    </li>
  );
}

function Parts({ parts }: { parts: ContextParts }) {
  const { tokens, claude, yours, results, tools } = parts.conversation;
  const said: Part[] = [
    { name: "Claude's replies and tool calls", tokens: claude },
    { name: "Your messages", tokens: yours },
    // What Claude Code adds by itself, and what its estimates leave out.
    { name: "Everything else", tokens: Math.max(0, tokens - claude - yours - results) },
  ]
    .filter((p) => p.tokens > 0)
    .sort(largestFirst);
  const loaded = parts.loaded.map((p) => ({ ...p, name: (p.id && NAMES[p.id]) || p.name })).sort(largestFirst);
  const most = Math.max(results, ...said.map((p) => p.tokens), ...loaded.map((p) => p.tokens));
  return (
    <>
      <h3 className="kd-context-caps">
        The conversation <span>{size(tokens)}</span>
      </h3>
      <ul className="kd-context-parts">
        {results > 0 && <Row part={{ name: "What tools gave back", tokens: results }} most={most} />}
        {toolsOf(tools).map((t) => (
          <Row key={t.tool ?? t.name} part={t} most={most} under />
        ))}
        {said.map((p) => (
          <Row key={p.name} part={p} most={most} />
        ))}
      </ul>
      <h3 className="kd-context-caps">
        Loaded before you write <span>{size(loaded.reduce((sum, p) => sum + p.tokens, 0))}</span>
      </h3>
      <ul className="kd-context-parts">
        {loaded.map((p) => (
          <Row key={p.name} part={p} most={most} />
        ))}
      </ul>
    </>
  );
}

function room({ tokens, max, autoCompact }: NonNullable<UsageInfo["context"]>): string {
  const about = (left: number) => `About ${Math.round(left / 1000)}k left`;
  if (autoCompact === null) return `${about(Math.max(0, max - tokens))}.`;
  if (tokens >= autoCompact) return "Past the mark where Claude Code compacts by itself.";
  return `${about(autoCompact - tokens)} before Claude Code compacts.`;
}

export function ContextDetails(props: {
  context: NonNullable<UsageInfo["context"]>;
  /** Off while the session isn't running: it can't compact or be asked again. */
  live: boolean;
  /** False when the session's provider doesn't report a category breakdown. */
  contextParts?: boolean;
  onCompact: () => void;
  onReadAgain: () => void;
}) {
  const { context, live, contextParts = true } = props;
  if (!contextParts)
    return (
      <>
        <p className="kd-context-room">{room(context)}</p>
        <p className="kd-context-room">Category breakdown isn't reported by this provider.</p>
      </>
    );
  const { parts } = context;
  if ("error" in parts)
    return (
      <>
        <p className="kd-context-error" role="alert">
          Couldn't read what fills the context: {parts.error}
        </p>
        <div className="kd-context-foot">
          <Button variant="secondary" disabled={!live} onClick={props.onReadAgain}>
            Try again
          </Button>
        </div>
      </>
    );
  const { claude, yours, results } = parts.conversation;
  return (
    <>
      <p className="kd-context-room">{room(context)}</p>
      <Parts parts={parts} />
      <div className="kd-context-foot">
        <span className="kd-context-room">Shares are estimates</span>
        {claude + yours + results > 0 && (
          <Button variant="secondary" disabled={!live} onClick={props.onCompact}>
            Compact context
          </Button>
        )}
      </div>
    </>
  );
}
