// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import { focusMessageBoxOf } from "../../../src/renderer/window/focus.js";

afterEach(() => {
  document.body.innerHTML = "";
});

/** The window's main region, focused as a session just shown leaves it, with these sessions' chats drawn. */
function draw(chats: string): HTMLElement {
  document.body.innerHTML = `<main tabindex="-1">${chats}</main>`;
  const main = document.querySelector("main") as HTMLElement;
  main.focus();
  return main;
}
const chat = (id: string, box = "") =>
  `<div data-session="${id}"><textarea class="kd-composer-box" id="${id}" ${box}></textarea></div>`;
const focused = () => document.activeElement?.id;
/** Lets the observer hear of a change. */
const heard = () => new Promise((r) => setTimeout(r));

it("focuses the session's own box, once it is drawn and takes text", async () => {
  const main = draw(chat("other"));
  focusMessageBoxOf(main, "a");
  main.insertAdjacentHTML("beforeend", chat("a", "disabled"));
  await heard();
  expect(document.activeElement).toBe(main);
  document.getElementById("a")?.removeAttribute("disabled");
  await vi.waitFor(() => expect(focused()).toBe("a"));
});

it("leaves the focus alone after Esc, or once you moved it", async () => {
  const main = draw("<button id='row'></button>");
  focusMessageBoxOf(main, "a");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  main.insertAdjacentHTML("beforeend", chat("a"));
  await heard();
  expect(document.activeElement).toBe(main);

  focusMessageBoxOf(main, "b");
  document.getElementById("row")?.focus();
  main.insertAdjacentHTML("beforeend", chat("b"));
  await heard();
  expect(focused()).toBe("row");
});
