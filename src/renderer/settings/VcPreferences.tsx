// Settings › Visual Companion: vc's own screen preferences. vc keeps them in the page's localStorage, which this
// window shares with the main one (both are app://kladler), so a pick here reaches open screens through a storage
// event, and the pane's own View menu and this page change the same value.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useState } from "react";
import {
  type OptionsLayoutName,
  type ScreenTheme,
  savedOptionsLayout,
  savedScreenTheme,
  saveOptionsLayout,
  saveScreenTheme,
} from "visual-companion/preferences";
import { fuzzyMatches } from "../fuzzy.js";

type VcRow = {
  id: string;
  label: string;
  note: string;
  options: { value: string; label: string }[];
  read: () => string;
  save: (value: string) => void;
};

const THEMES: Record<string, ScreenTheme> = { app: "app", light: "light", dark: "dark" };
const LAYOUTS: Record<string, OptionsLayoutName> = { rows: "rows", columns: "columns", scaled: "scaled" };

const ROWS: VcRow[] = [
  {
    id: "screenTheme",
    label: "Screen theme",
    note: "The theme screens open in. ☾ Dark in a screen's View menu still switches that one.",
    options: [
      { value: "app", label: "Like the app" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
    read: savedScreenTheme,
    save: (v) => saveScreenTheme(THEMES[v] ?? "app"),
  },
  {
    id: "optionsLayout",
    label: "Options",
    note: "How a screen's options sit when the screen asks for no layout. Its View menu changes this too.",
    options: [
      { value: "rows", label: "Rows" },
      { value: "columns", label: "Columns" },
      { value: "scaled", label: "Scaled" },
    ],
    read: savedOptionsLayout,
    save: (v) => saveOptionsLayout(LAYOUTS[v] ?? "rows"),
  },
];

/** The rows whose label or note has `q`; all of them when `q` is empty. */
export function vcRows(q: string): VcRow[] {
  return ROWS.filter((r) => fuzzyMatches(q, `${r.label} ${r.note}`));
}

export function VcPreferences({ rows }: { rows: VcRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Screens</h2>
      <div className="kd-settings-rows">
        {rows.map((r) => (
          <VcSetting key={r.id} row={r} />
        ))}
      </div>
    </div>
  );
}

function VcSetting({ row }: { row: VcRow }) {
  const [value, setValue] = useState(row.read);
  const labelId = `kd-row-${row.id}`;
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label" id={labelId}>
          {row.label}
          <span className="kd-settings-feature" aria-hidden="true">
            vc
          </span>
        </span>
        <span className="kd-settings-note">{row.note}</span>
      </div>
      <RadioGroup
        className="kd-segmented"
        aria-labelledby={labelId}
        value={value}
        onValueChange={(v) => {
          row.save(String(v));
          setValue(row.read());
        }}
      >
        {row.options.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-segment">
            <Radio value={o.value} className="kd-sr-only" />
            {o.label}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}
