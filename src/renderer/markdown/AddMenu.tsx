// The menu / opens where you write (board ME-add). Its keys are the text's own, in editor.ts: the caret stays there.

import {
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Minus,
  Pilcrow,
  Table,
  TextQuote,
} from "lucide-react";
import type { EditorView } from "prosemirror-view";
import { useLayoutEffect, useRef } from "react";
import type { Kind } from "./commands.js";
import { addingIn, addKind } from "./editor.js";
import { useBeside } from "./place.js";

const ICONS: Record<string, LucideIcon> = {
  ...{ text: Pilcrow, h1: Heading1, h2: Heading2, h3: Heading3, bullets: List, numbers: ListOrdered },
  ...{ tasks: ListTodo, table: Table, code: Code, quote: TextQuote, rule: Minus },
};

export function KindRow({ kind }: { kind: Kind }) {
  const Icon = ICONS[kind.id] ?? Pilcrow;
  return (
    <>
      <Icon size={14} aria-hidden="true" />
      <span>{kind.name}</span>
      <span aria-hidden="true">{kind.sign}</span>
    </>
  );
}

export function AddMenu({ view, onlyLines }: { view: EditorView; onlyLines: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const adding = view.hasFocus() ? addingIn(view.state, onlyLines) : null;
  const { at, picked } = adding ?? {};
  useBeside(ref, view, "below", adding && { from: adding.at, to: adding.at + 1 });
  useLayoutEffect(() => {
    if (at !== undefined) ref.current?.scrollIntoView({ block: "nearest" });
  }, [at]);
  useLayoutEffect(() => {
    if (picked !== undefined) ref.current?.children[picked]?.scrollIntoView({ block: "nearest" });
  }, [picked]);
  if (!adding) return null;
  return (
    <div ref={ref} id="kd-prose-adds" className="kd-prose-menu" role="listbox" aria-label="Add">
      {adding.kinds.map((kind, i) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: the caret keeps the focus, and its keys pick
        <div
          key={kind.id}
          id={`kd-prose-adds-${i}`}
          role="option"
          aria-selected={i === adding.picked}
          className="kd-prose-kind"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => addKind(view, adding, kind)}
        >
          <KindRow kind={kind} />
        </div>
      ))}
    </div>
  );
}
