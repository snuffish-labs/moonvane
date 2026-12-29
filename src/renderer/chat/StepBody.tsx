import { useContext } from "react";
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

function CallBody({ call, outcome, output }: { call: ToolCall; outcome: Outcome; output: string }) {
  const whole = useWholeOutput(call.id, showsOutput(call, outcome.status) ? output : "");
  return (
    <>
      {blocksOf(call, outcome.status, whole.output).map((block, i) => (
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

/** What a step did and all that came back, or all of what Claude thought or wrote. */
export function StepBody({ item, calls }: { item: Item; calls: Calls }) {
  if (item.kind === "call")
    return <CallBody call={item.call} outcome={calls.outcome(item.call)} output={calls.output(item.call)} />;
  if (item.kind === "thinking") return <p className="kd-step-thought">{item.text}</p>;
  return <ReplyMarkdown source={item.text} />;
}
