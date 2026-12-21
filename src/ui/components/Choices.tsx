import { Kbd } from "./Kbd.js";

/**
 * A surface's quick-pick choices as option rows that pick on a click: a row grows with a long title, where a
 * fixed-height button would spill it. The recommended row says so under its title and wears the chosen edge.
 */
export function Choices({
  choices,
  recommended,
  keys,
  onPick,
}: {
  choices: { id: string; title: string }[];
  recommended: string | null;
  /** Numbers the first nine rows with their 1–9 key chips. */
  keys: boolean;
  onPick: (choiceId: string) => void;
}) {
  return (
    <div className="kd-question-options">
      {choices.map((choice, i) => (
        <button
          key={choice.id}
          type="button"
          className="kd-choice"
          {...(recommended === choice.id ? { "data-recommended": "" } : {})}
          onClick={() => onPick(choice.id)}
        >
          <span className="kd-option-label">{choice.title}</span>
          {recommended === choice.id && <span className="kd-option-desc">Recommended</span>}
          {keys && i < 9 && <Kbd keys={String(i + 1)} />}
        </button>
      ))}
    </div>
  );
}
