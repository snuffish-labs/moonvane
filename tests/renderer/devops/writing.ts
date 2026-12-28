import { fireEvent, screen } from "@testing-library/react";

/** The field you write in, as markdown: jsdom can't type in its preview, which comment-field.visual.test.ts does. */
export function writingField(name?: string | RegExp): HTMLTextAreaElement {
  const markdown = screen.queryByRole("button", { name: "Markdown", pressed: false });
  if (markdown) fireEvent.click(markdown);
  return screen.getByRole<HTMLTextAreaElement>("textbox", name === undefined ? {} : { name });
}
