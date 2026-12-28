import { fireEvent, within } from "@testing-library/react";

/** The field `el` is, as markdown when it shows its text as it will look: jsdom can't type in that. */
function asMarkdown(el: HTMLElement): HTMLElement {
  if (!el.matches(".kd-prose")) return el;
  let around = el.parentElement;
  while (around && !within(around).queryByRole("button", { name: "Markdown" })) around = around.parentElement;
  if (!around) throw new Error("The field has no switch to markdown");
  fireEvent.click(within(around).getByRole("button", { name: "Markdown" }));
  // One switch can turn several.
  const field = [...around.querySelectorAll<HTMLElement>(".kd-prose-markdown")].find(
    (f) => f.ariaLabel === el.ariaLabel,
  );
  if (!field) throw new Error("The field doesn't show as markdown");
  return field;
}

/** Writes `text` in a field in place of what it holds, and gives the field that then has it. */
export function writeIn(field: HTMLElement, text: string): HTMLElement {
  const to = asMarkdown(field);
  fireEvent.change(to, { target: { value: text } });
  return to;
}

/** What a field holds, however it shows it. */
export const heldBy = (field: Element | null): string | null =>
  field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
    ? field.value
    : (field?.textContent ?? null);
