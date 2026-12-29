import { CodeBlock, ReplyMarkdown } from "./Markdown.js";
import type { Outcome } from "./outcome.js";
import { useWholeOutput } from "./outputs.js";
import { type Block, blocksOf } from "./step-detail.js";
import type { ToolCall } from "./turn.js";
import type { Item } from "./turn-steps.js";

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
  const whole = useWholeOutput(call.id, output);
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

/** What a step did and all that came back, or all of what Claude thought or wrote. */
export function StepBody(props: {
  item: Item;
  outcome: (call: ToolCall) => Outcome;
  outputs: ReadonlyMap<string, string>;
}) {
  const { item, outcome, outputs } = props;
  if (item.kind === "call")
    return <CallBody call={item.call} outcome={outcome(item.call)} output={outputs.get(item.call.id) ?? ""} />;
  if (item.kind === "thinking") return <p className="kd-step-thought">{item.text}</p>;
  return <ReplyMarkdown source={item.text} />;
}
