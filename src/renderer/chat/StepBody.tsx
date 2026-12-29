import { type ReactNode, useContext } from "react";
import { AGENT_STATUS } from "./AskedRows.js";
import { AgentsContext } from "./agents.js";
import { CodeBlock, ReplyMarkdown } from "./Markdown.js";
import type { Outcome } from "./outcome.js";
import { useWholeOutput } from "./outputs.js";
import { type Block, blocksOf, showsOutput } from "./step-detail.js";
import type { ToolCall } from "./turn.js";
import type { Item } from "./turn-steps.js";

export interface Calls {
  outcome: (call: ToolCall) => Outcome;
  output: (call: ToolCall) => string;
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "note") return <p className="kd-step-note">{block.text}</p>;
  if (block.kind === "code")
    return (
      <CodeBlock>
        <code className={`language-${block.lang}`}>{block.text}</code>
      </CodeBlock>
    );
  return (
    <section className="kd-step-prose">
      <h4>{block.name}</h4>
      <ReplyMarkdown source={block.text} />
    </section>
  );
}

/**
 * How each call of a turn went and what it gave back, by its agent where the session knows that: one in the background
 * goes on after its call, whose result only says that it started.
 */
export function useCalls(outcome: (call: ToolCall) => Outcome, outputs: ReadonlyMap<string, string>): Calls {
  const agents = useContext(AgentsContext)?.list;
  const agentOf = (call: ToolCall) => agents?.find((a) => a.toolUseId === call.id);
  return {
    outcome: (call) => {
      const agent = agentOf(call);
      return agent ? { ...outcome(call), status: AGENT_STATUS[agent.status] } : outcome(call);
    },
    output: (call) => {
      const agent = agentOf(call);
      return agent ? (agent.result ?? agent.summary ?? "") : (outputs.get(call.id) ?? "");
    },
  };
}

/** What a step did and all that came back, or all of what Claude thought or wrote; and the same as `text` to copy. */
export function useStep(item: Item, calls: Calls): { body: ReactNode; text: string } {
  const call = item.kind === "call" ? item.call : null;
  const status = call ? calls.outcome(call).status : "done";
  const whole = useWholeOutput(call?.id ?? "", call && showsOutput(call, status) ? calls.output(call) : "");
  if (item.kind !== "call") {
    const thought = <p className="kd-step-thought">{item.text}</p>;
    return { body: item.kind === "thinking" ? thought : <ReplyMarkdown source={item.text} />, text: item.text };
  }
  const blocks = blocksOf(item.call, status, whole.output);
  const body = (
    <>
      {blocks.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a step's blocks never change places.
        <BlockView key={i} block={block} />
      ))}
      {whole.cut && (
        <p className="kd-step-note" role={whole.failed ? "alert" : undefined}>
          {whole.cut}
        </p>
      )}
    </>
  );
  return { body, text: blocks.flatMap((b) => (b.kind === "note" ? [] : [b.text])).join("\n\n") };
}

export function StepBody({ item, calls }: { item: Item; calls: Calls }) {
  return useStep(item, calls).body;
}
