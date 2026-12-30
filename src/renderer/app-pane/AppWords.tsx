// Another app's window in words, where the system gives no picture of it (plan CU5, board CU-read): what Claude reads, with
// the part it uses marked. They look like the app's parts and do nothing: the app itself is where you use it.

import { useEffect, useRef } from "react";
import type { AppRead, ReadPart } from "../../shared/other-app.js";
import { rowsOf } from "./read-rows.js";

function Field({ name, value, more }: ReadPart) {
  return (
    <>
      {name && <span className="kd-app-word-of">{name}</span>}
      {value !== undefined && (
        <span className="kd-app-word-held">{value ? `${value}${more ? "…" : ""}` : "empty"}</span>
      )}
      {!name && value === undefined && "no name"}
    </>
  );
}

function wordsOf(kind: string, part: ReadPart) {
  const { name, value, more, untold } = part;
  if (untold) return `${name || "It"} holds something that isn't read: it can be a password`;
  if (kind === "Field") return <Field {...part} />;
  const held = value === name ? undefined : value;
  return ([name, held].filter(Boolean).join(", ") || "no name") + (more ? "…" : "");
}

export function AppWords({ read, on }: { read: AppRead; on: number | null }) {
  const marked = useRef<HTMLSpanElement>(null);
  // Chromium answers a scroll with a promise, which React would take for the effect's clean-up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `on` says that another part is marked.
  useEffect(() => {
    marked.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it.
    <dl className="kd-app-words" tabIndex={0} aria-label="What Claude reads">
      {read.title && (
        <>
          <dt>Window</dt>
          <dd>
            <b>{read.title}</b>
          </dd>
        </>
      )}
      {rowsOf(read.parts).map(({ kind, label, parts }) => (
        <div key={parts[0]?.[1]} className="kd-app-words-row" data-kind={kind}>
          <dt>{label}</dt>
          <dd>
            {parts.map(([part, at]) => (
              <span
                key={at}
                ref={at === on ? marked : null}
                className="kd-app-word"
                data-off={part.enabled ? undefined : ""}
                aria-current={at === on || undefined}
              >
                {wordsOf(kind, part)}
              </span>
            ))}
          </dd>
        </div>
      ))}
      {read.cut && (
        <div className="kd-app-words-row">
          <dt>More</dt>
          <dd>The window holds more than Claude reads at once.</dd>
        </div>
      )}
    </dl>
  );
}
