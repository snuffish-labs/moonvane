// What the card of a `use_app` or `use_other_app` call says: its steps in words.

import {
  type AppStep,
  appStepOf,
  type OtherAppStep,
  otherAppStepOf,
  USE_APP_TOOL,
  USE_OTHER_APP_TOOL,
} from "../protocol.js";

/** A part as you know it; one without a name by its number, which is all there is to say. */
const partOf = ({ on, name }: { on: number; name: string }) => (name ? `"${name}"` : `[${on}], which has no name`);

function inWords(step: AppStep | OtherAppStep): string {
  switch (step.do) {
    case "click":
      return `Click ${partOf(step)}`;
    case "fill":
      return `Fill in ${partOf(step)} with "${step.text}"`;
    case "press":
      return `Press ${step.key}`;
    case "type":
      // Each line end is a press of Enter, which sends the message in many apps.
      return `Type "${step.text.replace(/\r\n|\r|\n/g, "⏎")}"`;
    case "scroll":
      return `Scroll ${step.pages < 0 ? "up" : "down"} at ${partOf(step)}`;
    case "open":
      return `Go to ${step.address}`;
    case "back":
      return "Go back";
    case "reload":
      return "Load the page again";
  }
}

const STEP_OF = new Map<string, (v: unknown) => AppStep | OtherAppStep | null>([
  [USE_APP_TOOL, appStepOf],
  [USE_OTHER_APP_TOOL, otherAppStepOf],
]);

/** What a card says a call of these tools would do, one step a line; null for any other, and for one that isn't whole. */
export function stepsInWords(tool: string, input: Record<string, unknown>): string | null {
  const stepOf = STEP_OF.get(tool);
  const steps = stepOf && Array.isArray(input.steps) ? input.steps.map(stepOf) : [];
  const whole = steps.filter((step) => step !== null);
  return whole.length > 0 && whole.length === steps.length ? whole.map(inWords).join("\n") : null;
}
