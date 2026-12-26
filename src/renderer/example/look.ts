// How the example looks: as the Tour says the window does, and over that what was changed in the example's own Settings,
// which the Tour's next word for how the window looks must not take back.

import type { ExampleLook } from "../../shared/example.js";
import { lookCss } from "../../shared/look.js";

const style = document.head.appendChild(document.createElement("style"));
let its: ExampleLook | null = null;
let own: Partial<ExampleLook> = {};

function draw(): void {
  if (!its) return;
  const look = { ...its, ...own };
  document.documentElement.style.colorScheme = { system: "", mocha: "dark", latte: "light" }[look.theme];
  style.textContent = lookCss(look);
}

/** Looks as the window does. Main zooms the frame with the window, so of the text size only `--zoom` is left to set. */
export function wear(look: ExampleLook): void {
  its = look;
  draw();
}

/** Wears `change` over how the window looks, from now on. */
export function wearOwn(change: Partial<ExampleLook>): void {
  own = { ...own, ...change };
  draw();
}

/** Whether it is dark now, as main knows it of the window. */
export const isDark = (): boolean =>
  ({ system: matchMedia("(prefers-color-scheme: dark)").matches, mocha: true, latte: false })[
    own.theme ?? its?.theme ?? "system"
  ];
