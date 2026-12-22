// A list of open questions: each is answered where it stands, and the answer is a comment on its row.

import { asksQuestions, type DslNode, type EvalScope, evalBoolExpr } from "@moonvane/dsl";
import { Check, CircleCheck, CircleQuestionMark, CornerDownLeft } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Badge } from "./Badge.js";
import { Icon } from "./Icon.js";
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
  if (asksQuestions(node)) return node.children;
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

/** Where a question is answered: a button, or one for Claude's own answer too, then a field, then what was said. */
function Answer(props: { id: string; title: string; recommended: string | undefined; ctx: RenderCtx }) {
  const { id, title, recommended, ctx } = props;
  const said = ctx.state.draft.comments[id];
  const [writing, setWriting] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const keepsFocus = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: taking Claude's answer replaces the pressed button, and only `said` changes then.
  useEffect(() => {
    if (writing) boxRef.current?.querySelector("textarea")?.focus();
    // The last button is the one that opened the field: a second Enter must not take the answer they turned down.
    else if (keepsFocus.current) boxRef.current?.querySelector<HTMLElement>("button:last-of-type")?.focus();
    keepsFocus.current = false;
  }, [writing, said]);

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
  if (recommended && !said) {
    const takeIt = () => {
      keepsFocus.current = true;
      ctx.state.setComment(id, recommended);
    };
    return (
      <div ref={boxRef} className="kd-surf-answer" data-wide="true">
        <Button variant="secondary" aria-label={`Do that: ${title}`} onClick={takeIt}>
          <Check className="kd-surf-icon" aria-hidden="true" />
          Do that
        </Button>
        <Button variant="quiet" aria-label={`Say something else: ${title}`} onClick={() => setWriting(true)}>
          <CornerDownLeft className="kd-surf-icon" aria-hidden="true" />
          Say something else
        </Button>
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
  const recommended = resolvedStrOf(node.props.recommend, scope);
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
          {recommended && (
            <span className="kd-surf-question-pick">
              <Icon name="sparkles" />
              <span>
                <b>Claude recommends</b> <Prose text={recommended} />
              </span>
            </span>
          )}
          {subtitle && (
            <span className="kd-surf-row-sub">
              <Prose text={subtitle} />
            </span>
          )}
        </div>
        {badge && <Badge tone={resolvedStrOf(node.props.tone, scope)}>{badge}</Badge>}
        {renderChildren(node.children, ctx)}
        <Answer id={id} title={title} recommended={recommended} ctx={ctx} />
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
