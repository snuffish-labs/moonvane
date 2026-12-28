import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useRef } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { isKey, useKeys } from "../bound-keys.js";
import { canReadAgain, readCount } from "./by-claude.js";
import { ReadAgain } from "./ReadAgain.js";

/** Whether a key was pressed in what the foot opened: it isn't inside the review, but React passes its keys on to it. */
export const inClaudeRead = (target: EventTarget) =>
  target instanceof Element && target.closest(".kd-claude-read") !== null;

/** In a review's foot (boards FT-read and FT-read-so-far): how many files Claude read, which opens what it read of them. */
export function WhatClaudeRead(props: {
  firstRead: InboxPull["firstRead"];
  /** Whether it is all the foot says of Claude: then it starts with the Spark, and else with a dot. */
  isAlone: boolean;
  /** Has Claude read what it missed; undefined where nothing can. */
  onReadAgain: (() => Promise<void>) | undefined;
}) {
  const { firstRead, isAlone, onReadAgain } = props;
  const chips = useKeys();
  const rows = useRef<HTMLDListElement>(null);
  const count = readCount(firstRead);
  if (!count) return null;
  const { read, reads } = count;
  const of = `${read} of ${count.files} ${count.files === 1 ? "file" : "files"}`;
  return (
    <Popover>
      {isAlone ? <Spark size={12} /> : "·"}
      <PopoverTrigger className="kd-claude-read-open">
        {reads ? `Claude has read ${of} so far` : `Claude read ${of}`}
      </PopoverTrigger>
      <PopoverContent
        className="kd-claude-read"
        side="top"
        align="start"
        sideOffset={4}
        onKeyDown={(e) => {
          const again = rows.current?.querySelector<HTMLButtonElement>("[data-read-again]");
          if (!again || !isKey(e.nativeEvent, "pull.reply")) return;
          e.preventDefault();
          again.click();
        }}
      >
        <PopoverTitle className="kd-claude-read-title">
          {reads ? "What Claude has read" : "What Claude read"}
        </PopoverTitle>
        <dl ref={rows} className="kd-claude-read-rows">
          {count.rows.map((row) => (
            <div key={`${row.did} ${row.of[0]}`} data-warns={row.warns}>
              <dt>{row.did}</dt>
              <dd>
                {row.of.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </dd>
              {row.again && onReadAgain && canReadAgain(firstRead) && (
                <dd className="kd-claude-read-again">
                  <ReadAgain kbd={chips("pull.reply")} onReadAgain={onReadAgain} />
                </dd>
              )}
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
