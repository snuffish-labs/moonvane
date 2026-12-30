import type { TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { type KeyboardEvent, useContext, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { isKey, useKeys } from "../bound-keys.js";
import { Findable } from "../find/Findable.js";
import { typing } from "../keys.js";
import { wordsOf } from "./folded.js";
import type { Outcome } from "./outcome.js";
import { Mark, Result } from "./Receipt.js";
import { StepBody, useCalls } from "./StepBody.js";
import { lasted, type ToolCall } from "./turn.js";
import { type GroupKind, groupOf, type Item, isStep, stepDetail, stepVerb } from "./turn-steps.js";
import { SurfaceTitles } from "./UserMessage.js";
import "./steps.css";

const TABS: readonly [kind: GroupKind, name: string][] = [
  ["changed", "Changed"],
  ["ran", "Ran"],
  ["asked", "Asked"],
  ["read", "Read"],
];

/** A text's first line, as its row in the list. */
const lineOf = (text: string) => text.split("\n", 1)[0] ?? "";
const wroteIt = (item: Item) => (item.kind === "thinking" ? "Thought" : "Said");

type OutcomeOf = (call: ToolCall) => Outcome;

function RowCells({ item, outcome }: { item: Item; outcome: OutcomeOf }) {
  if (item.kind === "text") return lineOf(item.text);
  if (item.kind !== "call")
    return (
      <>
        <span className="kd-receipt-mark" />
        <span className="kd-step-verb">{wroteIt(item)}</span>
        <span className="kd-step-detail">{lineOf(item.text)}</span>
      </>
    );
  const now = outcome(item.call);
  return (
    <>
      <Mark status={now.status} />
      <span className="kd-step-verb">{stepVerb(item.call, now.status)}</span>
      <span className="kd-step-detail">{stepDetail(item.call)}</span>
      <Result {...now} failed={0} />
    </>
  );
}

/** What the picked step is, over all of it. */
function StepHead({ item, after, outcome }: { item: Item; after: string | null; outcome: OutcomeOf }) {
  const where = after && <span className="kd-steps-after">after “{after}”</span>;
  if (item.kind !== "call")
    return (
      <header className="kd-steps-title">
        <h3>{item.kind === "thinking" ? "What Claude thought" : "What Claude wrote"}</h3>
        {isStep(item) && where && <p>{where}</p>}
      </header>
    );
  const now = outcome(item.call);
  return (
    <header className="kd-steps-title">
      <h3>{stepDetail(item.call)}</h3>
      <p>
        <span>{stepVerb(item.call, now.status)}</span>
        <Result {...now} failed={0} />
        {where}
      </p>
    </header>
  );
}

/** Where the dialog opens: at one kind of step, else at all of them, and at the step `key`, else the first. */
export type StepsAt = { kind: GroupKind | null; key: string | null };

/**
 * Every step of a turn in the order it happened, under what Claude wrote on the way, and beside it all of the picked
 * one: what it did and what came back (board TD-steps).
 */
export function StepsDialog(props: {
  items: readonly Item[];
  outcome: OutcomeOf;
  outputs: ReadonlyMap<string, string>;
  asked: UIMessage | null;
  info: TurnInfo | null;
  at: StepsAt;
  open: boolean;
  onClose: () => void;
}) {
  const { items, asked, info, open, onClose } = props;
  const calls = useCalls(props.outcome, props.outputs);
  const { outcome } = calls;
  const chips = useKeys();
  const surfaces = useContext(SurfaceTitles);
  const list = useRef<HTMLOListElement>(null);
  const [kind, setKind] = useState(props.at.kind);
  const [key, setKey] = useState(props.at.key);

  const ofKind = (k: GroupKind) => items.filter((i) => i.kind === "call" && groupOf(i.call) === k);
  const shown = kind ? ofKind(kind) : items;
  const steps = items.filter(isStep);
  const picked = shown.find((i) => i.key === key) ?? shown.find(isStep);
  const at = picked ? shown.indexOf(picked) : -1;
  const failed = shown.filter((i) => i.kind === "call" && outcome(i.call).status === "error");
  const wrote = picked && items.slice(0, items.indexOf(picked)).findLast((i) => i.kind === "text");

  const go = (to: Item | undefined) => {
    if (!to) return;
    setKey(to.key);
    list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(to.key)}"]`)?.focus();
  };
  const goBy = (by: -1 | 1) => go(shown[at + by]);
  const goToFailure = () => go(failed.find((i) => shown.indexOf(i) > at) ?? failed[0]);

  const onKeyDown = (e: KeyboardEvent) => {
    // A code block opened large over it has its own.
    if ((e.target as Element).closest('[role="dialog"]') !== e.currentTarget) return;
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "j") goBy(1);
    else if (e.key === "k") goBy(-1);
    else if (isKey(e.nativeEvent, "steps.nextFailure")) goToFailure();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const took = info?.endedAt === undefined ? null : lasted(info.endedAt - info.startedAt);
  const about = asked && wordsOf(asked, surfaces.get(asked.id), Date.now());
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-preview kd-steps-dialog"
        aria-label="What this turn did"
        initialFocus='.kd-steps-row[aria-current="true"]'
        onKeyDown={onKeyDown}
      >
        <Tabs
          className="kd-preview-tabs"
          value={kind ?? "all"}
          onValueChange={(next) => setKind(next === "all" ? null : (next as GroupKind))}
        >
          <div className="kd-preview-bar">
            <h2 className="kd-steps-name">What this turn did</h2>
            <span className="kd-steps-about">{[about, took].filter(Boolean).join(" · ")}</span>
            <TabsList className="kd-tabs" aria-label="Steps to show">
              <TabsTab value="all">All {steps.length}</TabsTab>
              {TABS.map(([k, name]) => {
                const n = ofKind(k).length;
                return (
                  n > 0 && (
                    <TabsTab key={k} value={k}>
                      {name} {n}
                    </TabsTab>
                  )
                );
              })}
            </TabsList>
            <Button variant="quiet" kbd="Esc" onClick={onClose}>
              Close
            </Button>
          </div>
        </Tabs>
        <Findable>
          <div className="kd-steps-split">
            <ol ref={list} className="kd-steps kd-steps-list" aria-label="Steps" data-nav-list=".kd-steps-row">
              {shown.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className={isStep(item) ? "kd-steps-row kd-step" : "kd-steps-row kd-steps-said"}
                    data-key={item.key}
                    aria-current={item === picked || undefined}
                    tabIndex={item === picked ? 0 : -1}
                    onClick={() => setKey(item.key)}
                    onFocus={() => setKey(item.key)}
                  >
                    <RowCells item={item} outcome={outcome} />
                  </button>
                </li>
              ))}
            </ol>
            {picked && (
              <section key={picked.key} className="kd-steps kd-steps-shown" aria-label="The step">
                <StepHead item={picked} after={wrote ? lineOf(wrote.text) : null} outcome={outcome} />
                <StepBody item={picked} calls={calls} />
              </section>
            )}
          </div>
        </Findable>
        <footer className="kd-steps-foot">
          <span>
            {picked && isStep(picked) ? `Step ${steps.indexOf(picked) + 1} of ${steps.length}` : "Between two steps"}
          </span>
          <Button variant="quiet" kbd="K" disabled={at <= 0} onClick={() => goBy(-1)}>
            Previous
          </Button>
          <Button variant="quiet" kbd="J" disabled={at === shown.length - 1} onClick={() => goBy(1)}>
            Next
          </Button>
          {failed.length > 0 && (
            <Button variant="quiet" kbd={chips("steps.nextFailure")} onClick={goToFailure}>
              Next failure
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
