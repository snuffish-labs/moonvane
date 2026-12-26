import { fireEvent, screen, within } from "@testing-library/react";

/** Goes to Files in the pull request's review that is open, which opens on Overview. */
export function openFiles(review?: HTMLElement): void {
  const tab = (review ? within(review) : screen).getByRole("tab", { name: /^Files/ });
  // As a real click does; jsdom's leaves the focus where it was.
  tab.focus();
  fireEvent.click(tab);
}
