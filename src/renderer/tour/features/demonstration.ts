// How a demonstration is written down (plan TR7): plain data, which the Tour reads for its sentences and the example
// plays (`src/renderer/example/play.ts`).

/**
 * One thing a person would do, with the real keys or a real control. Names and keys are written as the app shows them:
 * a control by the start of its name, `in` a region by the start of its, keys as in a feature's texts, one press after
 * another with a space between ("{leader} {space.needsYou}").
 */
export type Act =
  /** `unless` these words show already: for a key that hides what it shows, where that depends on the window's width. */
  | { press: string; unless?: string }
  | { click: string; in?: string; twice?: true }
  /** Rests the pointer on a control, for what shows only then. */
  | { point: string; in?: string }
  /** Right-clicks a control. */
  | { menu: string; in?: string }
  /** Types the letters that a hint has on a control, once the hint key has put them there. */
  | { hint: string; in?: string }
  /** Selects these words with the mouse. */
  | { select: string }
  /** Writes in the field that has the focus; in a dropdown, picks the option that starts so. */
  | { write: string }
  /** Something from outside the window, by its name in the demonstration's start. */
  | { happens: string };

/**
 * What must be on screen: words, the control that is picked, by its name and, where another has a pick of that name, `in`
 * which region or group it is, or that words that were there have left.
 */
export type Shown = string | { picked: string; in?: string } | { gone: string };

export type Step = {
  /** The sentence under the example, with its keys as a feature's texts have them. */
  says: string;
  does: readonly Act[];
  /** What is there after it, and wasn't before when the step does something. */
  shows: Shown;
};

export type Demonstration = {
  /** What it starts from, by its name in its group's `starts`; without, three sessions at work of which two ask something. */
  from?: string;
  steps: readonly [Step, ...Step[]];
};
