// The Settings window (plan M2): sections on the left with one search over every row, the chosen section's rows on
// the right. Saved as you change; there is no Apply.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useEffect, useRef, useState } from "react";
import type { Settings } from "../../settings.js";
import { Kbd } from "../../ui/components/Kbd.js";

type Row = {
  key: keyof Settings;
  label: string;
  note: string;
  options: { value: Settings[keyof Settings]; label: string }[];
};
type Section = { id: string; title: string; groups: { title: string; rows: Row[] }[] };

const SECTIONS: Section[] = [
  {
    id: "appearance",
    title: "Appearance",
    groups: [
      {
        title: "Theme",
        rows: [
          {
            key: "theme",
            label: "Theme",
            note: "Follows your system unless you pick one. Mocha is dark, Latte is light.",
            options: [
              { value: "system", label: "System" },
              { value: "mocha", label: "Mocha" },
              { value: "latte", label: "Latte" },
            ],
          },
        ],
      },
    ],
  },
];

const matches = (row: Row, query: string) =>
  `${row.label} ${row.note} ${row.options.map((o) => o.label).join(" ")}`.toLowerCase().includes(query);

type Props = {
  settings: Settings;
  onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>;
  mac: boolean;
};

export function SettingsView({ settings, onChange, mac }: Props) {
  const [shown, setShown] = useState(SECTIONS[0]?.id);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "f" && (mac ? e.metaKey : e.ctrlKey)) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac]);

  const q = query.trim().toLowerCase();
  // Searching looks through every section; otherwise only the chosen one shows.
  const sections = q
    ? SECTIONS.map((s) => ({
        ...s,
        groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => matches(r, q)) })),
      }))
        .map((s) => ({ ...s, groups: s.groups.filter((g) => g.rows.length > 0) }))
        .filter((s) => s.groups.length > 0)
    : SECTIONS.filter((s) => s.id === shown);

  const change = (key: keyof Settings, value: string) => {
    setError(null);
    onChange(key, value as Settings[typeof key]).catch((err: unknown) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  };

  return (
    <div className="kd-settings">
      <nav className="kd-settings-nav" aria-label="Settings sections">
        <div className="kd-settings-search">
          <input
            aria-label="Search settings"
            ref={search}
            type="search"
            placeholder="Search settings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Kbd keys={`${mac ? "⌘" : "Ctrl"}F`} />
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="kd-settings-section"
            aria-current={!q && s.id === shown ? "page" : undefined}
            onClick={() => {
              setQuery("");
              setShown(s.id);
            }}
          >
            {s.title}
          </button>
        ))}
      </nav>
      <main className="kd-settings-main">
        {error && (
          <p className="kd-settings-error" role="alert">
            {error}
          </p>
        )}
        {sections.length === 0 && <p className="kd-settings-note">No setting matches “{query.trim()}”.</p>}
        {sections.map((s) => (
          <section key={s.id} className="kd-settings-page" aria-labelledby={`kd-settings-${s.id}`}>
            <header className="kd-settings-head">
              <h1 id={`kd-settings-${s.id}`}>{s.title}</h1>
              <span className="kd-settings-saved">Saved as you change</span>
            </header>
            {s.groups.map((g) => (
              <div key={g.title} className="kd-settings-group">
                <h2 className="kd-settings-caps">{g.title}</h2>
                <div className="kd-settings-rows">
                  {g.rows.map((r) => (
                    <div key={r.key} className="kd-settings-row">
                      <div className="kd-settings-text">
                        <span className="kd-settings-label" id={`kd-row-${r.key}`}>
                          {r.label}
                        </span>
                        <span className="kd-settings-note">{r.note}</span>
                      </div>
                      <RadioGroup
                        className="kd-segmented"
                        aria-labelledby={`kd-row-${r.key}`}
                        value={settings[r.key]}
                        onValueChange={(value) => change(r.key, String(value))}
                      >
                        {r.options.map((o) => (
                          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                          <label key={o.value} className="kd-segment">
                            <Radio value={o.value} className="kd-sr-only" />
                            {o.label}
                          </label>
                        ))}
                      </RadioGroup>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ))}
      </main>
    </div>
  );
}
