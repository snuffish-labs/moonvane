import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type RefObject, useMemo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { kept } from "./filter.js";
import { isGenerated } from "./generated.js";
import "./file-filter.css";

/** What is typed in a file list's filter, and the files it keeps: all of them while it is empty. */
export function useFileFilter(files: FileDiff[]) {
  const [text, setText] = useState("");
  const query = text.trim();
  const matches = useMemo(() => (query === "" ? files : kept(files, query)), [files, query]);
  return { text, setText, query, matches };
}
export type Filter = ReturnType<typeof useFileFilter>;

/** The first `selector` in the file list that `el` is in. */
const inList = (el: Element, selector: string) =>
  el.closest(".kd-review-files")?.querySelector<HTMLElement>(selector) ?? null;

/**
 * The filter over a review's file list (boards FT-filter and FT-suggested), with how many files it keeps. ↓ goes into the
 * list, ↵ to the first match and Esc clears it; on an empty filter Esc leaves it, as it leaves every text field.
 */
export function FileFilter(props: {
  filter: Filter;
  files: FileDiff[];
  /** The key that brings the focus here, on its chip. */
  kbd: string;
  /** ↵: go to the first file shown. */
  onEnter: () => void;
  box?: RefObject<HTMLInputElement | null>;
}) {
  const { filter, files, kbd, onEnter, box } = props;
  // As over the list, the generated files aren't in the count.
  const count = (list: FileDiff[]) => list.filter((f) => !isGenerated(f)).length;
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => inList(e.currentTarget, ".kd-file-go")?.focus(),
      Enter: onEnter,
      ...(filter.text !== "" && { Escape: () => filter.setText("") }),
    };
    const act = keys[e.key];
    if (!act || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // Esc here is the filter's, not the panel's or the review's around it.
    e.stopPropagation();
    act();
  };
  return (
    <label className="kd-review-filter">
      <input
        ref={box}
        type="search"
        aria-label="Filter files"
        placeholder="Filter files"
        value={filter.text}
        onChange={(e) => {
          filter.setText(e.target.value);
          // What it found shows from its first row.
          const list = inList(e.currentTarget, ".kd-review-files-list");
          if (list) list.scrollTop = 0;
        }}
        onKeyDown={onKeyDown}
      />
      <span className="kd-tree-count" aria-live="polite">
        {filter.query !== "" && `${count(filter.matches)} of ${count(files)}`}
      </span>
      <Kbd keys={kbd} />
    </label>
  );
}

/** Where the files would be when the filter keeps none (board FT-no-match). */
export function NoMatch({ filter }: { filter: Filter }) {
  if (filter.query === "" || filter.matches.length > 0) return null;
  const clear = (from: Element) => {
    // The button goes away with the filter's text, so the focus goes back to where that was typed.
    inList(from, ".kd-review-filter input")?.focus();
    filter.setText("");
  };
  return (
    <div className="kd-tree-empty">
      <span>No file matches “{filter.query}”.</span>
      <Button
        variant="secondary"
        kbd="Esc"
        onClick={(e) => clear(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          clear(e.currentTarget);
        }}
      >
        Clear filter
      </Button>
    </div>
  );
}
