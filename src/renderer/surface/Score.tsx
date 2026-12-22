import { Icon } from "./Icon.js";

/** How far up a scale something is. The word or number beside it says the same, so a screen reader skips the dots. */
export function Dots({ on, of }: { on: number; of: number }) {
  return (
    <span className="kd-surf-dots" aria-hidden="true">
      {Array.from({ length: of }, (_, i) => i + 1).map((n) => (
        <span key={n} data-on={n <= on || undefined} />
      ))}
    </span>
  );
}

const LEVELS = ["low", "medium", "high"];

/** A confidence or a risk: its dots, then its words. */
export function Level({ level, tone, children }: { level: string; tone?: string; children: string }) {
  return (
    <span className="kd-surf-level" data-tone={tone}>
      <Dots on={LEVELS.indexOf(level) + 1} of={LEVELS.length} />
      {children}
    </span>
  );
}

type ScoreProps = {
  label: string;
  /** Claude's score; 0 is none. */
  start: number;
  /** The user's, when they changed it. */
  own: number | undefined;
  scale: number;
  disabled: boolean | undefined;
  onScore: (score: number | null) => void;
};

/** A matrix's score: dots and a number, with the select that changes it lying unseen over them. */
export function Score({ label, start, own, scale, disabled, onScore }: ScoreProps) {
  const score = own ?? start;
  const changed = own !== undefined && start > 0;
  return (
    <span className="kd-surf-score" data-changed={changed || undefined}>
      <Dots on={score} of={scale} />
      <span className="kd-surf-score-number" aria-hidden="true">
        {score || "—"}
      </span>
      {changed && <span className="kd-surf-score-was">was {start}</span>}
      <Icon name="chevron-down" />
      <select
        aria-label={label}
        value={score}
        disabled={disabled}
        onChange={(e) => {
          const next = Number(e.target.value);
          onScore(next === start ? null : next);
        }}
      >
        <option value={0}>—</option>
        {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}/{scale}
          </option>
        ))}
      </select>
    </span>
  );
}
