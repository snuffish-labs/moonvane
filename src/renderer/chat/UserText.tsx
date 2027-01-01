import { splitFences, splitInlineCode } from "./fences.js";
import { CodeBlock } from "./Markdown.js";

/** The user's words stay as typed; inline `code` and ``` blocks show as code. */
export function UserText({ text }: { text: string }) {
  return (
    <>
      {splitFences(text).map((s, i) => {
        if (s.kind === "text") {
          const parts = splitInlineCode(s.text);
          if (parts.length === 1 && parts[0]?.kind === "text") {
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
            return <span key={i}>{s.text}</span>;
          }
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
            <span key={i}>
              {parts.map((part, j) =>
                part.kind === "code" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: inline segments of a sent message never reorder.
                  <code key={j} className="kd-inline-code">
                    {part.code}
                  </code>
                ) : (
                  part.text
                ),
              )}
            </span>
          );
        }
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
