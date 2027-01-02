import type { ProviderId, Report, TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { Fragment, memo, useContext, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { providerName } from "../parts/provider-badge.js";
import { useNote } from "../review/menus.js";
import { Answered } from "./Answered.js";
import { useFar } from "./far-replies.js";
import { ImageTurnContext } from "./image-reading.js";
import { CodePreview, ReplyMarkdown } from "./Markdown.js";
import { outcomeOf } from "./outcome.js";
import { PeekedContext } from "./peeked.js";
import { Receipt, Steps } from "./Receipt.js";
import { type PeekAt, StepPeek } from "./StepPeek.js";
import { type StepsAt, StepsDialog } from "./StepsDialog.js";
import { SessionLinksContext } from "./session-links.js";
import { type ToolCall, type ToolResults, toolOutputs, toolStatus } from "./turn.js";
import { type Row, receiptGroups, turnParts } from "./turn-steps.js";
import { SessionNote } from "./UserMessage.js";

/**
 * The assistant's text. The turn's final reply gets Preview under it: its Markdown, large in the file preview. Not a
 * coordinator's, whose lines are about sessions and follow them, which a preview wouldn't.
 */
function Reply({
  text,
  final,
  titled,
  provider,
}: {
  text: string;
  final: boolean;
  /** Its first paragraph is the turn's result line. */
  titled: boolean;
  provider?: ProviderId | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const previews = useContext(SessionLinksContext) === null;
  const reply = useRef<HTMLDivElement>(null);
  useFar(reply, text);
  const { note, copy } = useNote();
  const preview = () => {
    setEverOpened(true);
    setOpen(true);
  };
  const offers = final && previews;
  const label = `${providerName(provider)}'s reply`;
  return (
    <ContextMenu
      ref={reply}
      className="kd-reply"
      top={{ kind: "none", label }}
      groups={[
        [
          { label: "Copy", onSelect: () => void copy(text, label) },
          ...(offers ? [{ label: "Preview", onSelect: preview }] : []),
        ],
      ]}
    >
      <div className="kd-msg kd-read">
        <ReplyMarkdown source={text} titled={titled} showsImages />
      </div>
      {offers && (
        <div className="kd-reply-actions">
          <Button variant="quiet" onClick={preview}>
            Preview
          </Button>
        </div>
      )}
      {everOpened && <CodePreview text={text} lang="md" open={open} onClose={() => setOpen(false)} />}
      {note}
    </ContextMenu>
  );
}

/** One of a report's three texts, empty when there is nothing: Claude often writes that word where none was asked for. */
const said = (text: string) => text.trim().replace(/^(nothing|none)\.?$/i, "");

/**
 * What the session told its coordinator, under the label a coordinator's own messages have. Plain text but for code: as
 * Markdown, a path such as `src/**` would lose its stars.
 */
function ReportLine({ report, asksBelow }: { report: Report; asksBelow: boolean }) {
  const parts: [name: string, text: string][] = [
    ["Done", said(report.done)],
    ["Left", said(report.left)],
    ["Learned", said(report.learned)],
    ...(report.asks && !asksBelow ? [["Asked", report.asks.question] satisfies [string, string]] : []),
  ];
  return (
    <div className="kd-told">
      <p className="kd-said-by">Report · to the coordinator</p>
      <dl>
        {parts.map(([name, text]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd data-open={(name === "Left" && text !== "") || undefined}>
              {(text || "Nothing.")
                .split(/`([^`]+)`/)
                // biome-ignore lint/suspicious/noArrayIndexKey: a piece's place in the text is its identity.
                .map((piece, i) => (i % 2 === 1 ? <code key={i}>{piece}</code> : piece))}
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

interface ClaudeTurnProps {
  /** The assistant's messages of the turn, and the session's notes among them. */
  messages: readonly UIMessage[];
  results: ToolResults;
  /** What you asked the turn. */
  asked?: UIMessage | null;
  /** The turn runs: unanswered calls are running, and its newest text isn't final yet. */
  live: boolean;
  /** The text whose first paragraph is the turn's result line (`turnResult`), so it isn't repeated here. */
  result: string | null;
  /** How the turn ended, and what broke it. */
  info?: TurnInfo | null;
  /** What a coordinator decided without you in it stands under it. */
  listed?: boolean;
  /** Its session's folder is gone, and with it the files the receipt would list. */
  folderGone?: boolean;
  /** What its report asks you stands over the message box. */
  asksBelow?: boolean;
  /** The session's provider backend; absent defaults to Claude. */
  provider?: ProviderId | undefined;
}

function sameTurn(prev: ClaudeTurnProps, next: ClaudeTurnProps): boolean {
  if (prev.live !== next.live || prev.result !== next.result || prev.listed !== next.listed) return false;
  if (prev.folderGone !== next.folderGone || prev.asksBelow !== next.asksBelow || prev.provider !== next.provider)
    return false;
  if (prev.info?.end !== next.info?.end || prev.info?.endedAt !== next.info?.endedAt) return false;
  if (prev.info?.error !== next.info?.error) return false;
  if (prev.messages.length !== next.messages.length) return false;
  return prev.messages.every(
    (m, i) =>
      m === next.messages[i] &&
      m.parts.every((p) => p.type !== "tool-call" || prev.results.get(p.id) === next.results.get(p.id)),
  );
}

/** The assistant's side of one turn: the receipt of what it did, every step in order behind a link, then what it wrote. */
export const ClaudeTurn = memo(function ClaudeTurn(props: ClaudeTurnProps) {
  const { messages, results, live, result, provider } = props;
  const { end, error } = props.info ?? {};
  // The steps last opened stay after close, so the dialog can finish closing and give focus back.
  const [opened, setOpened] = useState<{ at: StepsAt; n: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState<PeekAt | null>(null);
  const show = (at: StepsAt) => {
    setPeek(null);
    setOpened({ at, n: (opened?.n ?? 0) + 1 });
    setOpen(true);
  };
  const { steps, shown, inOrder } = turnParts(messages, error, props.listed);
  const outputs = toolOutputs(messages);
  const status = (call: ToolCall) => {
    const now = toolStatus(call, results, live);
    return now === "idle" && end === "error" ? "unfinished" : now;
  };
  const outcome = (call: ToolCall) => outcomeOf(call, status(call), outputs.get(call.id) ?? "");
  const calls = steps.flatMap((s) => (s.kind === "call" ? [s.call] : []));
  const stepsOf = (row: Row) => steps.flatMap((s) => (s.kind === "call" && row.calls.includes(s.call) ? [s.key] : []));
  const peeked = {
    key: peek?.row ?? null,
    open: (row: Row, at: Element) => setPeek({ row: row.key, steps: stepsOf(row), at }),
    openAll: (row: Row) => show({ kind: null, key: stepsOf(row)[0] ?? null }),
  };
  const endedAt = props.info?.endedAt ?? null;
  const turn = useMemo(() => ({ live, endedAt }), [live, endedAt]);
  return (
    <ImageTurnContext.Provider value={turn}>
      {calls.length > 0 && !props.folderGone && (
        <PeekedContext.Provider value={peeked}>
          <Receipt groups={receiptGroups(calls, outcome)} live={live} onMore={(kind) => show({ kind, key: null })} />
        </PeekedContext.Provider>
      )}
      {steps.length > 0 && <Steps steps={steps} outcome={outcome} onOpen={() => show({ kind: null, key: null })} />}
      <StepPeek
        {...{ steps, outcome, outputs, peek }}
        onStep={(key) => setPeek((was) => was && { ...was, steps: [key] })}
        onAll={(key) => show({ kind: null, key })}
        onClose={() => setPeek(null)}
      />
      {opened && (
        <StepsDialog
          key={opened.n}
          {...{ items: inOrder, outcome, outputs, open }}
          at={opened.at}
          asked={props.asked ?? null}
          info={props.info ?? null}
          onClose={() => setOpen(false)}
        />
      )}
      {shown.map((s) => {
        if (s.kind === "note") return <SessionNote key={s.key} message={s.message} />;
        if (s.kind === "answers") return <Answered key={s.key} what="answered" words={s.answers.join(" · ")} />;
        if (s.kind === "report")
          return <ReportLine key={s.key} report={s.report} asksBelow={props.asksBelow === true} />;
        if (s.kind === "started")
          return (
            <Answered key={s.key} what="started" words={`${s.sessions} ${s.sessions === 1 ? "session" : "sessions"}`} />
          );
        const final = s.last && !live && end !== "stopped" && end !== "error";
        return <Reply key={s.key} text={s.text} final={final} titled={result === s.key} provider={provider} />;
      })}
    </ImageTurnContext.Provider>
  );
}, sameTurn);
