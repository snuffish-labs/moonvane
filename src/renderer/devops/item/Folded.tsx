// A description as it shows on an item's page: whole when it is short, else folded (boards item-folded and
// item-unfolded). The page's → and ← press the lines here, which it finds by `data-unfold`.

import type { RichText as Text } from "@moonvane/azure-devops/protocol";
import { useMemo, useRef, useState } from "react";
import { Button } from "../../../ui/components/Button.js";
import { cutsOff, Folded, useUnfold } from "../../find/unfold.js";
import { Chevron } from "../../list/ListGroup.js";
import { useWrittenBack } from "../../written.js";
import { foldOf } from "./folds.js";
import { linksTo, RichText } from "./RichText.js";

export function FoldedText({ text }: { text: Text }) {
  const fold = useMemo(() => foldOf(text), [text]);
  const back = useWrittenBack();
  // The line that holds the link you came back to is open, as the link takes the focus.
  const [open, setOpen] = useState<ReadonlySet<number>>(() => {
    if (back === null || fold === null || fold === "cut") return new Set();
    return new Set(fold.parts.flatMap((part, line) => (linksTo(part.text, back) ? [line] : [])));
  });
  // From what is open by then: ⇧→ presses every line at once.
  const toggle = (line: number) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(line)) next.add(line);
      return next;
    });
  const cut = fold === "cut" && !open.has(0);
  const read = useRef<HTMLDivElement>(null);
  useUnfold(read, (match) => {
    const hidden = cut && cutsOff(match, "[data-cut]");
    if (hidden) toggle(0);
    return hidden;
  });
  if (fold === null || fold === "cut") {
    return (
      <>
        {/* A link in what is cut away still takes the focus, and the browser would scroll the cut text to it. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the focus is a link's inside it, never the text's own */}
        <div ref={read} className="kd-item-read" data-cut={cut || undefined} onFocus={() => cut && toggle(0)}>
          <RichText text={text} />
        </div>
        {fold === "cut" && (
          <div>
            <Button variant="quiet" data-unfold="" aria-expanded={!cut} onClick={() => toggle(0)}>
              {cut ? "Show all" : "Show less"}
            </Button>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {fold.first && (
        <div className="kd-item-read">
          <RichText text={fold.first} />
        </div>
      )}
      <ul className="kd-item-folds">
        {fold.parts.map((part, line) => (
          // A text's parts keep their order, and two may have the same name.
          // biome-ignore lint/suspicious/noArrayIndexKey: the order is the part's only name
          <li key={line}>
            <button
              type="button"
              className="kd-item-unfold"
              data-unfold=""
              aria-expanded={open.has(line)}
              onClick={() => toggle(line)}
            >
              <Chevron open={open.has(line)} />
              {/* The spaces are for a screen reader, which reads the line as one name. */}
              <b>{part.name}</b> <span className="kd-item-mono">{part.count}</span>{" "}
              {!open.has(line) && <span className="kd-item-note">{part.words}</span>}
            </button>
            <Folded open={open.has(line)} onUnfold={() => toggle(line)}>
              {() => (
                <div className="kd-item-read">
                  <RichText text={part.text} />
                </div>
              )}
            </Folded>
          </li>
        ))}
      </ul>
    </>
  );
}
