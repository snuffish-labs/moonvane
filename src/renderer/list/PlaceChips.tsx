import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import "./list.css";

const ALL = "all";

/**
 * The repositories over a list, which shows them all, or only those in `shown`: a project has several, and one press picks
 * one. Nothing while there is one.
 */
export function PlaceChips({
  places,
  shown,
  onShow,
}: {
  places: readonly { id: string; name: string; count: number }[];
  shown: readonly string[] | null;
  onShow: (id: string | null) => void;
}) {
  if (places.length < 2) return null;
  const chips = [{ id: ALL, name: "All", count: places.reduce((n, p) => n + p.count, 0) }, ...places];
  const [only, ...others] = shown ?? [ALL];
  return (
    <RadioGroup
      className="kd-place-chips"
      aria-label="Repository"
      value={others.length === 0 ? (only ?? "") : ""}
      onValueChange={(id) => onShow(id === ALL ? null : id)}
    >
      {chips.map((p) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={p.id} className="kd-place-chip" data-shown={(shown ?? [ALL]).includes(p.id) || undefined}>
          <Radio value={p.id} className="kd-sr-only" />
          {p.name} <span>{p.count}</span>
        </label>
      ))}
    </RadioGroup>
  );
}
