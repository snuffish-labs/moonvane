import { act, fireEvent, screen } from "@testing-library/react";
import { withHighlights } from "./highlights.js";

/** Presses ⌘F where the focus is and types `word`; what the box says of it, and the box. Going to a match takes a task. */
export async function findWord(word: string): Promise<{ count: string | null; field: HTMLElement }> {
  withHighlights();
  // A view loads its find box after itself.
  await act(() => import("../../src/renderer/find/FindInPage.js"));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "f", ctrlKey: true });
  const field = screen.getByRole("textbox", { name: "Find" });
  await act(async () => fireEvent.change(field, { target: { value: word } }));
  return { count: field.closest(".kd-find")?.querySelector(".kd-find-count")?.textContent ?? null, field };
}
