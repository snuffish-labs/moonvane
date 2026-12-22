// A list of open questions: each is answered where it stands, and the answer is a comment on its row.

import { type DslNode, type EvalScope, evalBoolExpr, iconNamed } from "@moonvane/dsl";
import { CircleCheck, CircleQuestionMark, CornerDownLeft } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Badge } from "./Badge.js";
import { Prose } from "./Prose.js";
import {
  combinedOption,
  itemTargetOf,
  nodeAttrs,
  type RenderCtx,
  renderChildren,
  resolvedStrOf,
  resolveValue,
  scopeOf,
} from "./primitives.js";

const isQuestion = ({ kind, props }: DslNode): boolean =>
  kind === "row" &&
  (props.icon?.kind === "string" || props.icon?.kind === "ident") &&
  iconNamed(props.icon.value) === "circle-question-mark" &&
  !props["on-click"] &&
  !props.href;

/** Whether a list asks the user something: every row in it has a question icon and does nothing of its own. */
export const asksQuestions = (list: DslNode): boolean => list.children.length > 0 && list.children.every(isQuestion);

function isHidden(node: DslNode, scope: EvalScope): boolean {
  if (node.kind === "when") {
    const expr = node.args[0] ?? node.props.expr;
    return expr?.kind !== "string" || !evalBoolExpr(expr.value, scope).value;
  }
  return node.kind === "popover" && node.props.open !== undefined && !resolveValue(node.props.open, scope);
}

/** The questions that can be answered now. A mockup's are part of its picture, and a loop's rows are data. */
function questionsIn(node: DslNode, ctx: RenderCtx): DslNode[] {
  if (node.kind === "frame" || node.kind === "each" || isHidden(node, scopeOf(ctx))) return [];
  if (node.kind === "list" && asksQuestions(node)) return node.children;
  const drawn = (node.kind === "options" && combinedOption(node, ctx)) || node;
  return drawn.children.flatMap((child) => questionsIn(child, ctx));
}

/** How many questions still wait for an answer; pressing it goes to the first of them. */
export function QuestionCount({ ctx }: { ctx: RenderCtx }) {
  const questions = questionsIn(ctx.surface, ctx);
  if (ctx.readOnly || ctx.preview || questions.length === 0) return null;
  const open = questions.filter((q) => !ctx.state.draft.comments[q.id ?? ""]).length;
  if (open === 0) {
    return (
      <span className="kd-surf-asks" data-done="true">
        <CircleCheck className="kd-surf-icon" aria-hidden="true" />
        All answered
      </span>
    );
  }
  const goToFirst = (e: MouseEvent<HTMLButtonElement>) => {
    const row = e.currentTarget.closest(".kd-surf")?.querySelector<HTMLElement>(".kd-surf-question[data-open]");
    for (let at = row?.closest("details"); at; at = at.parentElement?.closest("details")) at.open = true;
    row?.querySelector<HTMLElement>(".kd-surf-answer :is(button, textarea)")?.focus();
  };
  return (
    <button type="button" className="kd-surf-asks" onClick={goToFirst}>
      <CircleQuestionMark className="kd-surf-icon" aria-hidden="true" />
      {open} {open === 1 ? "question" : "questions"} for you
    </button>
  );
}

/** Where a question is answered: a button, then a field, then what was said with a way to change it. */
function Answer({ id, title, ctx }: { id: string; title: string; ctx: RenderCtx }) {
  const said = ctx.state.draft.comments[id];
  const [writing, setWriting] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const keepsFocus = useRef(false);
  useEffect(() => {
    if (writing) boxRef.current?.querySelector("textarea")?.focus();
    else if (keepsFocus.current) boxRef.current?.querySelector("button")?.focus();
    keepsFocus.current = false;
  }, [writing]);

  if (ctx.viewingPrevious || ctx.preview) return null;
  if (ctx.readOnly) return said ? <p className="kd-surf-answer kd-surf-answer-said">{said}</p> : null;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const done = e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey);
    if (!done || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // Else Esc also leaves what the surface or the window is in.
    e.stopPropagation();
    keepsFocus.current = true;
    setWriting(false);
  };
  if (writing) {
    // Leaving the field keeps it open: closing it would move the button being pressed from under the pointer.
    return (
      <div ref={boxRef} className="kd-surf-answer" data-wide="true">
        <textarea
          className="kd-surf-input"
          rows={2}
          aria-label={`Your answer: ${title}`}
          placeholder="Your answer"
          value={said ?? ""}
          onChange={(e) => ctx.state.setComment(id, e.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
    );
  }
  return (
    <div ref={boxRef} className="kd-surf-answer" data-wide={said ? "true" : undefined}>
      {said && <p className="kd-surf-answer-said">{said}</p>}
      <Button
        variant={said ? "quiet" : "secondary"}
        aria-label={`${said ? "Change your answer" : "Answer"}: ${title}`}
        onClick={() => setWriting(true)}
      >
        {!said && <CornerDownLeft className="kd-surf-icon" aria-hidden="true" />}
        {said ? "Change" : "Answer"}
      </Button>
    </div>
  );
}

function Question({ node, index, ctx }: { node: DslNode; index: number; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const full = resolvedStrOf(node.props.title, scope) ?? resolvedStrOf(node.args[0], scope) ?? "";
  // Claude often numbers its questions in the text; that number is the one the chat and the answer refer to.
  const [, own, rest] = /^(\d+)[.)]\s+(.*)$/s.exec(full) ?? [];
  const title = rest ?? full;
  const subtitle = resolvedStrOf(node.props.subtitle, scope);
  const badge = resolvedStrOf(node.props.badge, scope);
  const id = itemTargetOf(node.id, ctx) ?? "";
  return (
    <li
      className="kd-surf-question"
      data-open={ctx.viewingPrevious || !ctx.state.draft.comments[id] || undefined}
      {...nodeAttrs(node, ctx)}
    >
      <span className="kd-surf-question-number">{own ?? index + 1}</span>
      <div className="kd-surf-question-main">
        <div className="kd-surf-row-body">
          <span className="kd-surf-question-title">
            <Prose text={title} />
          </span>
          {subtitle && (
            <span className="kd-surf-row-sub">
              <Prose text={subtitle} />
            </span>
          )}
        </div>
        {badge && <Badge tone={resolvedStrOf(node.props.tone, scope)}>{badge}</Badge>}
        {renderChildren(node.children, ctx)}
        <Answer id={id} title={title} ctx={ctx} />
      </div>
    </li>
  );
}

export function QuestionList({ node, ctx }: { node: DslNode; ctx: RenderCtx }): ReactNode {
  return (
    <ol className="kd-surf-questions" {...nodeAttrs(node, ctx)}>
      {node.children.map((q, i) => (
        <Question key={q.id ?? i} node={q} index={i} ctx={ctx} />
      ))}
    </ol>
  );
}
