// What the card of a `use_app` call says: its steps in words.

import { type AppStep, appStepOf } from "../protocol.js";

function inWords(step: AppStep): string {
  switch (step.do) {
    case "click":
      return `Click "${step.name}"`;
    case "fill":
      return `Fill in "${step.name}" with "${step.text}"`;
    case "press":
      return `Press ${step.key}`;
    case "open":
      return `Go to ${step.address}`;
    case "back":
      return "Go back";
    case "reload":
      return "Load the page again";
  }
}

/** What a card says a call of `use_app` would do, one step a line; null when it isn't whole, for the input as it is. */
export function stepsInWords(input: Record<string, unknown>): string | null {
  const steps = Array.isArray(input.steps) ? input.steps.map(appStepOf) : [];
  const whole = steps.filter((step) => step !== null);
  return whole.length > 0 && whole.length === steps.length ? whole.map(inWords).join("\n") : null;
}
