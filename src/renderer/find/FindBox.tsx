import { ChevronDown, ChevronUp, X } from "lucide-react";
import type { Ref } from "react";
import { Button } from "../../ui/components/Button.js";
import { isBound } from "../bound-keys.js";
import "./find.css";

const ICON = { size: 14, "aria-hidden": true } as const;

/** The find box at the top right of the pane it searches (⌘F): what to look for, which match this is, and the steps. */
export function FindBox(props: {
  field: Ref<HTMLInputElement>;
  query: string;
  onQuery: (query: string) => void;
  /** The match gone to, counted from 0, and how many there are. */
  at: number;
  count: number;
  /** Whether they are still being looked for, so that none so far says nothing. */
  looking: boolean;
  /** What it doesn't search; null when it searches everything there is to see. */
  leftOut: string | null;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}) {
  const { field, query, onQuery, at, count, looking, leftOut, onStep, onClose } = props;
  const none = count === 0;
  const nothing = none && !looking && query !== "";
  const which = `${(at + 1).toLocaleString("en")} of ${count.toLocaleString("en")}`;
  return (
    <search
      className="kd-find"
      aria-label="Find"
      onKeyDown={(e) => {
        // The view must not hear what is typed here, nor ⌘↵, which sends a review; the window's other keys still work.
        if (e.key === "Enter" || !(e.metaKey || e.ctrlKey || e.altKey || isBound(e.nativeEvent))) e.stopPropagation();
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onClose();
      }}
    >
      <div className="kd-find-row">
        <input
          ref={field}
          className="kd-find-field"
          aria-label="Find"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          }}
        />
        <span className="kd-find-count" role="status" data-none={nothing || undefined}>
          {nothing ? "No matches" : none || query === "" ? "" : which}
        </span>
        <Button variant="quiet" kbd="⇧↵" aria-label="Previous match" disabled={none} onClick={() => onStep(-1)}>
          <ChevronUp {...ICON} />
        </Button>
        <Button variant="quiet" kbd="↵" aria-label="Next match" disabled={none} onClick={() => onStep(1)}>
          <ChevronDown {...ICON} />
        </Button>
        <Button variant="quiet" kbd="Esc" aria-label="Close find" onClick={onClose}>
          <X {...ICON} />
        </Button>
      </div>
      {leftOut && <p className="kd-find-left-out">{leftOut}</p>}
    </search>
  );
}
