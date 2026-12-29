import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { Fragment, type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { Button } from "../../ui/components/Button.js";
import { typing } from "../keys.js";
import { FileRefButton, LinkErrors, useCopy } from "./Markdown.js";
import type { Outcome } from "./outcome.js";
import { Result } from "./Receipt.js";
import { type Calls, StepBody, useCalls, useStep } from "./StepBody.js";
import type { ToolCall } from "./turn.js";
import { inputPath, type Step, stepDetail } from "./turn-steps.js";
import "./steps.css";

/** What the popup is open on: a row's steps, by their keys, and where the row stands. */
export interface PeekAt {
  row: string;
  steps: readonly string[];
  at: Element;
}

/** The step's name, a link where it is a file, and how it went. */
function Head({ item, calls, copy, onClose }: { item: Step; calls: Calls; copy: string | null; onClose: () => void }) {
  const [label, write] = useCopy();
  const call = item.kind === "call" ? item.call : null;
  const path = call && inputPath(call);
  const name = call ? stepDetail(call) : item.kind === "thinking" ? "What Claude thought" : "What Claude wrote";
  return (
    <LinkErrors>
      <header className="kd-preview-bar kd-step-peek-head">
        <h3>{path ? <FileRefButton path={path}>{name}</FileRefButton> : name}</h3>
        {/* How several edits went stands in the receipt's row, right over them. */}
        {call && copy !== null && <Result {...calls.outcome(call)} failed={0} />}
        {copy !== null && (
          <Button variant="quiet" onClick={() => write(copy)}>
            {label}
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </header>
    </LinkErrors>
  );
}

function PeekBody(props: {
  steps: readonly Step[];
  shown: readonly [Step, ...Step[]];
  calls: Calls;
  onStep: (key: string) => void;
  onAll: (key: string) => void;
  onClose: () => void;
}) {
  const { steps, shown, calls, onStep, onAll, onClose } = props;
  const [first, ...rest] = shown;
  const step = useStep(first, calls);
  const at = steps.indexOf(first);
  const body = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another step starts at its top; the box stays, for the focus.
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [first.key]);
  const before = steps[at - 1];
  const after = steps[steps.indexOf(shown.at(-1) ?? first) + 1];

  const onKeyDown = (e: KeyboardEvent) => {
    // A code block opened large over it has its own.
    if ((e.target as Element).closest('[role="dialog"]') !== e.currentTarget.closest('[role="dialog"]')) return;
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "j" && e.key !== "k")) return;
    const to = e.key === "j" ? after : before;
    if (to) onStep(to.key);
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the keys its own buttons show.
    <div className="kd-step-peek-all" onKeyDown={onKeyDown}>
      <Head item={first} calls={calls} copy={rest.length > 0 ? null : step.text} onClose={onClose} />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys. */}
      <div ref={body} className="kd-step-peek-body" data-one={rest.length === 0 || undefined} tabIndex={0}>
        <Fragment key={first.key}>{step.body}</Fragment>
        {rest.map((item) => (
          <StepBody key={item.key} item={item} calls={calls} />
        ))}
      </div>
      <footer className="kd-steps-foot">
        <span>
          {rest.length > 0 ? `${shown.length} of ${steps.length} steps` : `Step ${at + 1} of ${steps.length}`}
        </span>
        <Button variant="quiet" onClick={() => onAll(first.key)}>
          All steps
        </Button>
        <Button variant="quiet" kbd="K" disabled={!before} onClick={() => before && onStep(before.key)}>
          Previous
        </Button>
        <Button variant="quiet" kbd="J" disabled={!after} onClick={() => after && onStep(after.key)}>
          Next
        </Button>
      </footer>
    </div>
  );
}

/** A row's step in a small popup at the row: what it did and what came back (board TD-row). */
export function StepPeek(props: {
  steps: readonly Step[];
  outcome: (call: ToolCall) => Outcome;
  outputs: ReadonlyMap<string, string>;
  peek: PeekAt | null;
  onStep: (key: string) => void;
  /** Goes on to the step among all of the turn's. */
  onAll: (key: string) => void;
  onClose: () => void;
}) {
  const { steps, peek } = props;
  // Back to the row, which has no part in opening the popup that it knows of.
  const toRow = () => peek?.at.querySelector("button")?.focus({ preventScroll: true });
  const onClose = () => {
    toRow();
    props.onClose();
  };
  const calls = useCalls(props.outcome, props.outputs);
  const [first, ...rest] = steps.filter((i) => peek?.steps.includes(i.key));
  return (
    <Popover open={first !== undefined} onOpenChange={(next) => !next && onClose()}>
      {peek && first && (
        <PopoverContent
          className="kd-step-peek kd-steps"
          side="bottom"
          align="start"
          anchor={peek.at}
          aria-label="The step"
          initialFocus=".kd-step-peek-body"
          finalFocus="none"
        >
          <PeekBody
            {...{ steps, calls, onClose }}
            shown={[first, ...rest]}
            onStep={props.onStep}
            onAll={(key) => {
              toRow();
              props.onAll(key);
            }}
          />
        </PopoverContent>
      )}
    </Popover>
  );
}
