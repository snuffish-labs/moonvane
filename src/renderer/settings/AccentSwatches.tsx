// Settings › Appearance › Accent: a round swatch per colour, as the board draws them. Each swatch shows its own
// token, so it keeps its colour whichever accent is picked.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import type { CSSProperties } from "react";

const SWATCHES = [
  { value: "mauve", label: "Mauve", color: "var(--primary-mauve)" },
  { value: "pink", label: "Pink", color: "var(--accent-pink)" },
  { value: "blue", label: "Blue", color: "var(--accent-blue)" },
  { value: "teal", label: "Teal", color: "var(--accent-teal)" },
  { value: "green", label: "Green", color: "var(--accent-green)" },
  { value: "peach", label: "Peach", color: "var(--accent-peach)" },
  { value: "red", label: "Red", color: "var(--accent-red)" },
];

export const ACCENT_OPTIONS = SWATCHES.map(({ value, label }) => ({ value, label }));

export function AccentSwatches({
  labelId,
  value,
  onPick,
}: {
  labelId: string;
  value: string | null;
  onPick: (value: string) => void;
}) {
  return (
    <RadioGroup
      className="kd-accent-swatches"
      aria-labelledby={labelId}
      value={value}
      onValueChange={(v) => onPick(String(v))}
    >
      {SWATCHES.map((s) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={s.value} className="kd-accent-swatch" title={s.label}>
          <Radio value={s.value} className="kd-sr-only" />
          <span className="kd-accent-dot" style={{ "--swatch": s.color } as CSSProperties} />
          <span className="kd-sr-only">{s.label}</span>
        </label>
      ))}
    </RadioGroup>
  );
}
