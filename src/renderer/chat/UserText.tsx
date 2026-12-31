import { splitFences } from "./fences.js";
import { CodeBlock } from "./Markdown.js";

/** The user's words stay as typed; only their ``` blocks show as code, in the code view. */
export function UserText({ text }: { text: string }) {
  return (
    <>
      {splitFences(text).map((s, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
        if (s.kind === "text") return <span key={i}>{s.text}</span>;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
          <CodeBlock key={i}>
            <code className={s.lang ? `language-${s.lang}` : undefined}>{s.code}</code>
          </CodeBlock>
        );
      })}
    </>
  );
}
