import { COMPACT_FLAG, type CompactInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { memo } from "react";
import { clock, clockTime } from "../clock.js";
import { Folded } from "../find/unfold.js";
import { Stop } from "./FoldRow.js";
import { ReplyMarkdown } from "./Markdown.js";
import { textOf } from "./UserMessage.js";

const size = (tokens: number) => (tokens < 1000 ? String(tokens) : `${Math.round(tokens / 1000)}k`);

/** `142k tokens became 18k`, or as much of it as Claude Code wrote down. */
function became({ before, after }: CompactInfo): string {
  if (before === undefined) return after === undefined ? "" : `Now ${size(after)} tokens`;
  return after === undefined ? `It was ${size(before)} tokens` : `${size(before)} tokens became ${size(after)}`;
}

function Row({ info, today }: { info: CompactInfo; today: number }) {
  const facts = became(info);
  const when = info.at === undefined ? null : clock(info.at, today);
  return (
    <>
      <span className="kd-fold-mine">
        <span className="kd-fold-words">Compacted</span>
        <Stop after="Compacted" />
      </span>
      <span className="kd-fold-claude">
        <span className="kd-fold-what">
          <strong>Claude goes on from a summary</strong>
          <Stop after="summary" />
          {facts && (
            <span>
              {facts}
              <Stop after={facts} />
            </span>
          )}
        </span>
      </span>
      <span className="kd-fold-when">
        {when?.time}
        {when?.day && <span> {when.day}</span>}
      </span>
    </>
  );
}

/** In place of your `/compact` while it runs. */
export function Compacting({ tokens }: { tokens: number | undefined }) {
  return (
    <div className="kd-compacted">
      <h3>Compacting</h3>
      {tokens !== undefined && <p>{size(tokens)} tokens so far</p>}
    </div>
  );
}

/** Where the conversation was compacted: a row that opens the summary Claude goes on from, which nobody wrote to you. */
export const CompactRow = memo(function CompactRow({
  message,
  open,
  today,
  onToggle,
}: {
  message: UIMessage;
  open: boolean;
  /** Today, so the row says `yesterday` once the day is over. */
  today: string;
  onToggle: (id: string) => void;
}) {
  const info = message.metadata?.[COMPACT_FLAG] as CompactInfo;
  const now = Date.parse(today);
  const toggle = () => onToggle(message.id);
  const facts = [info.at !== undefined && clockTime(info.at, now), became(info)].filter(Boolean).join(", ");
  return (
    <>
      <button type="button" className="kd-fold" data-compact="" aria-live="off" aria-expanded={open} onClick={toggle}>
        {open ? (
          <>
            <span className="kd-fold-mine">
              <span className="kd-fold-again">Fold the summary</span>
            </span>
            <span className="kd-fold-claude" />
            <span className="kd-fold-when" />
          </>
        ) : (
          <Row info={info} today={now} />
        )}
      </button>
      <Folded open={open} onUnfold={toggle}>
        {() => (
          <div className="kd-turn">
            <div className="kd-turn-mine" data-compact="">
              <div className="kd-turn-stick">
                <div className="kd-compacted">
                  <h3>Compacted</h3>
                  {facts && <p>{facts}</p>}
                </div>
              </div>
            </div>
            <div className="kd-turn-claude">
              <div className="kd-result">
                <h4>What Claude goes on from</h4>
              </div>
              <div className="kd-msg kd-read">
                <ReplyMarkdown source={textOf(message)} />
              </div>
            </div>
          </div>
        )}
      </Folded>
    </>
  );
});
