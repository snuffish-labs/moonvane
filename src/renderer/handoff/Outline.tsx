// A handoff's sections (board I · 2 Review the handoff), written as they will be read (plan ME5). They are one text to
// you, so one switch under them turns them all to markdown.

import type { HandoffOutline } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { CommentMarkdown } from "../chat/Markdown.js";
import { MarkdownField, useMarkdownSwitch } from "../markdown/Field.js";

/** The outline's sections, in the file's order and with plan or standalone headings. */
export const SECTIONS: { key: keyof HandoffOutline; plan: string; standalone: string }[] = [
  { key: "goal", plan: "Goal of the plan", standalone: "Goal" },
  { key: "done", plan: "Done in this phase", standalone: "Done" },
  { key: "decisions", plan: "Decisions and why", standalone: "Decisions and why" },
  { key: "didntWork", plan: "What didn't work", standalone: "What didn't work" },
  { key: "next", plan: "Next steps", standalone: "Next steps" },
  { key: "readFirst", plan: "Read first", standalone: "Read first" },
  { key: "questions", plan: "Open questions", standalone: "Open questions" },
];

/** Each section's text; a list is one point a line. */
export type Draft = Record<keyof HandoffOutline, string>;

export const draftOf = (o: HandoffOutline): Draft =>
  Object.fromEntries(
    SECTIONS.map(({ key }) => {
      const v = o[key];
      return [key, typeof v === "string" ? v : v.map((item) => `- ${item}`).join("\n")];
    }),
  ) as Draft;

/** The points of a list: each line that isn't empty, whether it was written as a point or not. */
const pointsOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])(?:\s+|$)/, "").trim())
    .filter(Boolean);

/** What the edited text saves as. */
export function outlineOfDraft(d: Draft): HandoffOutline {
  return {
    goal: d.goal.trim(),
    done: d.done.trim(),
    decisions: pointsOf(d.decisions),
    didntWork: pointsOf(d.didntWork),
    next: pointsOf(d.next),
    readFirst: pointsOf(d.readFirst),
    questions: pointsOf(d.questions),
  };
}

type Key = keyof HandoffOutline;

/** Whether it is a text; a list keeps only its points and the looks of their words. */
const isText = (key: Key) => key === "goal" || key === "done";

export function Outline(props: {
  draft: Draft;
  /** Whether it is between two phases of a plan. */
  inPlan: boolean;
  /** Undefined for one that is only read. */
  onChange: ((draft: Draft) => void) | undefined;
}) {
  const { draft, inPlan, onChange } = props;
  const { asMarkdown, markdownSwitch, onKey } = useMarkdownSwitch();
  /** The section you wrote in last, which goes on as the text turns. */
  const last = useRef<HTMLElement | null>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (onChange && !e.defaultPrevented && onKey(e.nativeEvent)) e.preventDefault();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: as the text turns
  useLayoutEffect(() => {
    last.current?.querySelector<HTMLElement>(asMarkdown ? ".kd-prose-markdown" : ".kd-prose")?.focus();
  }, [asMarkdown]);
  const section = (key: Key, name: string, text: ReactNode) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notes which section has the focus
    <section key={key} className="kd-handoff-section" onFocus={(e) => (last.current = e.currentTarget)}>
      <h3 className="kd-handoff-caps">{name}</h3>
      {text}
    </section>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the switch's key from the sections in it
    <div className="kd-handoff-written" onKeyDown={onKeyDown}>
      <div className="kd-handoff-outline">
        {SECTIONS.map(({ key, plan, standalone }) => {
          const name = inPlan ? plan : standalone;
          if (!onChange) return section(key, name, <CommentMarkdown source={draft[key] || "None."} />);
          return section(
            key,
            name,
            <Written
              {...{ name, asMarkdown, isText: isText(key), value: draft[key] }}
              onChange={(text) => onChange({ ...draft, [key]: text })}
            />,
          );
        })}
      </div>
      {onChange && markdownSwitch}
    </div>
  );
}

function Written(props: {
  name: string;
  isText: boolean;
  asMarkdown: boolean;
  value: string;
  onChange: (text: string) => void;
}) {
  const { name, isText, asMarkdown, value, onChange } = props;
  const field = useRef<HTMLElement>(null);
  return (
    <MarkdownField
      {...{ value, onChange, field, asMarkdown }}
      label={name}
      lines={!isText}
      hint="None."
      quiet="always"
    />
  );
}
