// Settings › Appearance › Text size: Small, Default and Large, or Custom with a percent box for any whole percent in
// TEXT_PERCENT's range. The box sends on Enter or when it loses focus; main checks the number.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useEffect, useState } from "react";
import { TEXT_PERCENT, TEXT_SIZES, type TextSize, zoomFactor } from "../../shared/settings.js";

const NAMED = [
  { value: "small", label: "Small" },
  { value: "default", label: "Default" },
  { value: "large", label: "Large" },
];
const CUSTOM = "custom";

export function TextSizeControl({
  labelId,
  value,
  onPick,
}: {
  labelId: string;
  value: string;
  onPick: (value: string) => void;
}) {
  // A custom size reaches the page as its digits, like every row's value.
  const size: TextSize = /^\d+$/.test(value) ? Number(value) : (TEXT_SIZES.find((t) => t === value) ?? "default");
  const percent = Math.round(zoomFactor(size) * 100);
  const custom = typeof size === "number";
  const [draft, setDraft] = useState(String(percent));
  useEffect(() => setDraft(String(percent)), [percent]);
  const send = () => {
    if (draft !== String(size)) onPick(draft);
  };
  return (
    <div className="kd-text-size">
      <RadioGroup
        className="kd-segmented"
        aria-labelledby={labelId}
        value={custom ? CUSTOM : value}
        // Custom starts from the size showing now, so picking it changes nothing until the box does.
        onValueChange={(v) => onPick(v === CUSTOM ? String(percent) : String(v))}
      >
        {[...NAMED, { value: CUSTOM, label: "Custom" }].map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-segment">
            <Radio value={o.value} className="kd-sr-only" />
            {o.label}
          </label>
        ))}
      </RadioGroup>
      {custom && (
        <span className="kd-text-percent">
          <input
            type="number"
            aria-label="Custom text size in percent"
            min={TEXT_PERCENT.min}
            max={TEXT_PERCENT.max}
            step={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={send}
            onKeyDown={(e) => {
              if (e.key === "Enter") send();
            }}
          />
          %
        </span>
      )}
    </div>
  );
}
