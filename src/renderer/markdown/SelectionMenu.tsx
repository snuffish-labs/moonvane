// The menu over selected words (board ME-select): how they look, where they link to, and what kind of block they are in.

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Bold, ChevronDown, Code, Italic, Link, type LucideIcon } from "lucide-react";
import { toggleMark } from "prosemirror-commands";
import type { Mark, MarkType } from "prosemirror-model";
import { type EditorState, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { isMac, modKey } from "../keys.js";
import { safeHref } from "../parts/safe-href.js";
import { KindRow } from "./AddMenu.js";
import { kindAt, kindsOf } from "./commands.js";
import { useBeside } from "./place.js";
import { marks, nodes } from "./schema.js";

const LOOKS: { type: MarkType; name: string; key: string; icon: LucideIcon }[] = [
  { type: marks.strong, name: "Bold", key: "B", icon: Bold },
  { type: marks.em, name: "Italic", key: "I", icon: Italic },
  { type: marks.code, name: "Code", key: "E", icon: Code },
];

const hasMark = ({ doc, selection: { from, to } }: EditorState, type: MarkType) => doc.rangeHasMark(from, to, type);

/** The first link in the selection, and whether all of the selected words are in it. */
function linkIn({ doc, selection: { from, to } }: EditorState): { link: Mark | undefined; isAll: boolean } {
  const links: (Mark | undefined)[] = [];
  doc.nodesBetween(from, to, (node) => {
    if (node.isInline) links.push(marks.link.isInSet(node.marks));
  });
  const link = links.find((one) => one !== undefined);
  return { link, isAll: link !== undefined && links.every((one) => one?.eq(link)) };
}

/** Whether words are selected that can look another way. */
const isMarkable = ({ selection }: EditorState) =>
  selection instanceof TextSelection && !selection.empty && selection.$from.parent.type !== nodes.codeBlock;

/** Asks where the selected words link to. An empty address takes the link away. */
function LinkTo({ view, onlyLines, onDone }: { view: EditorView; onlyLines: boolean; onDone: () => void }) {
  const [{ link, isAll }] = useState(() => linkIn(view.state));
  const [href, setHref] = useState<string>(link?.attrs.href ?? "");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  const said = href.trim();
  // An address without its scheme is one all the same; anything else is a place in the repository.
  const to = safeHref(said) ?? (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/|$)/i.test(said) ? `https://${said}` : said);
  // HTML in Azure DevOps has no repository around it, so a place in one is no address there.
  const isRefused = onlyLines && to !== "" && safeHref(to) === null;
  const save = () => {
    if (isRefused) return;
    if (!isAll || to !== link?.attrs.href) {
      const { tr, selection } = view.state;
      tr.removeMark(selection.from, selection.to, marks.link);
      if (to) tr.addMark(selection.from, selection.to, marks.link.create({ ...link?.attrs, href: to }));
      view.dispatch(tr);
    }
    onDone();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
    e.preventDefault();
    if (e.key === "Enter") save();
    else onDone();
  };
  return (
    <>
      <input
        ref={ref}
        type="text"
        className="kd-prose-link"
        aria-label="Where the words link to"
        placeholder="Paste or type an address"
        aria-invalid={isRefused}
        value={href}
        onChange={(e) => setHref(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        className="kd-prose-tool"
        disabled={isRefused}
        title={isRefused ? "Write a whole address, such as https://example.com" : undefined}
        onClick={save}
      >
        {to === "" && link ? "Remove link" : "Link"}
        <Kbd keys="↵" />
      </button>
    </>
  );
}

export function SelectionMenu(props: { view: EditorView; onlyLines: boolean; pressing: boolean }) {
  const { view, onlyLines, pressing } = props;
  const { state } = view;
  const ref = useRef<HTMLDivElement>(null);
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const shows = isMarkable(state) && !pressing && (view.hasFocus() || inside || open || linking);
  const { from, to } = state.selection;
  useBeside(ref, view, "above", shows ? { from, to } : null);
  // ⌘K is the palette's, but for selected words it is their link.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k" || !isMarkable(view.state)) return;
      e.preventDefault();
      e.stopPropagation();
      setLinking(true);
    };
    view.dom.addEventListener("keydown", onKey);
    return () => view.dom.removeEventListener("keydown", onKey);
  }, [view]);
  // Only when it was true: a set in each letter's effect, even to the same, has React count fast typing as a loop.
  useEffect(() => {
    if (linking && !isMarkable(state)) setLinking(false);
  }, [linking, state]);
  if (!shows) return null;
  const back = () => {
    setLinking(false);
    view.focus();
  };
  const kinds = kindsOf(onlyLines).filter((kind) => !kind.adds);
  const at = kindAt(state);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Format"
      className="kd-prose-tools"
      onFocus={() => setInside(true)}
      onBlur={() => setInside(false)}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        // A menu that just opened doesn't have the focus yet.
        setOpen(false);
        back();
      }}
    >
      {linking ? (
        <LinkTo view={view} onlyLines={onlyLines} onDone={back} />
      ) : (
        <>
          {LOOKS.map(({ type, name, key, icon: Icon }) => (
            <button
              key={name}
              type="button"
              className="kd-prose-tool"
              title={name}
              aria-pressed={hasMark(state, type)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMark(type)(view.state, view.dispatch)}
            >
              <Icon size={14} aria-hidden="true" />
              <span className="kd-sr-only">{name}</span>
              <Kbd keys={modKey(isMac(), key)} />
            </button>
          ))}
          <button
            type="button"
            className="kd-prose-tool"
            title="Link"
            aria-pressed={hasMark(state, marks.link)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setLinking(true)}
          >
            <Link size={14} aria-hidden="true" />
            <span className="kd-sr-only">Link</span>
            <Kbd keys={modKey(isMac(), "K")} />
          </button>
          <Menu open={open} onOpenChange={setOpen}>
            <MenuTrigger className="kd-prose-tool kd-prose-kind-now" title="What kind of block it is">
              {kinds.find((kind) => kind.id === at)?.name ?? "Text"}
              <ChevronDown size={14} aria-hidden="true" />
            </MenuTrigger>
            <MenuContent
              className="kd-ctx"
              aria-label="Turn into"
              align="end"
              sideOffset={4}
              finalFocus="none"
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") view.focus();
              }}
            >
              {kinds.map((kind) => (
                <MenuItem
                  key={kind.id}
                  className="kd-ctx-item kd-prose-kind"
                  value={kind.id}
                  label={kind.name}
                  disabled={kind.id !== at && !kind.run(view.state)}
                  onSelect={() => {
                    if (kind.id !== at) kind.run(view.state, view.dispatch, view);
                    view.focus();
                  }}
                >
                  <KindRow kind={kind} />
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        </>
      )}
    </div>
  );
}
