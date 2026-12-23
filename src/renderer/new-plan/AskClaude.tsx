// The line under the plan (plan PN3) where you tell Claude in words what the plan is for. ↵ sends it.

import { Button } from "../../ui/components/Button.js";

export function AskClaude(props: {
  words: string;
  setWords: (words: string) => void;
  /** What it says while empty, and its name. */
  label: string;
  /** What its button does. */
  act: string;
  disabled: boolean;
  onAsk: () => void;
}) {
  const { words, disabled, onAsk } = props;
  const off = disabled || words.trim() === "";
  return (
    <div className="kd-newplan-ask">
      <textarea
        rows={1}
        aria-label={props.label}
        placeholder={props.label}
        readOnly={disabled}
        value={words}
        onChange={(e) => props.setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          if (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          if (!off) onAsk();
        }}
      />
      <Button variant="secondary" kbd="↵" disabled={off} onClick={onAsk}>
        {props.act}
      </Button>
    </div>
  );
}
