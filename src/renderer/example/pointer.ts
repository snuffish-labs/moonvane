// Who plays a demonstration (plan TR17, board TR-pointer): a pointer that goes to what it clicks, and the keys it
// presses. It stands over the app and outside the page's body, so no step takes its words for the app's.

import "./pointer.css";
import type { KeyMap } from "../../shared/key-map.js";
import { isMac } from "../keys.js";
import { pressOf, written } from "../tour/features/feature.js";
import { glide, isActed, rest, restOnHoldToo } from "./pace.js";

const GLIDE_MS = 900;
/** How long it stands on a control before it presses, so you see which one. */
const AIM_MS = 350;
const PRESS_MS = 140;
const RIPPLE_MS = 420;
const FADE_MS = 180;
/** How long a key is there before it goes down; shorter for the next ones of several. */
const KEY_MS = 450;
const NEXT_KEY_MS = 220;
const DOWN_MS = 170;
const READ_KEY_MS = 350;

type Spot = { x: number; y: number };

const stage = document.createElement("div");
stage.className = "kd-played";
stage.setAttribute("aria-hidden", "true");
stage.innerHTML = `<span class="kd-played-ripple"></span>
  <svg class="kd-played-pointer" viewBox="0 0 24 24"><path d="M4 2v17l4.6-4.1 3 6.7 3-1.3-3-6.6 6.4-.5z" /></svg>
  <span class="kd-played-keys"></span>`;
const [ripple, pointer, keys] = stage.children as unknown as [HTMLElement, SVGElement, HTMLElement];
/** Where the arrow's tip is. */
let at: Spot = { x: 0, y: 0 };

function put(spot: Spot): void {
  at = spot;
  stage.style.setProperty("--x", `${spot.x}px`);
  stage.style.setProperty("--y", `${spot.y}px`);
}

/** Has the pointer stand in the example before it does anything, so that you see it is played for you. */
export function enter(): void {
  put({ x: innerWidth * 0.62, y: innerHeight * 0.5 });
  document.documentElement.append(stage);
}

/** Takes it away, once the example is yours. */
export const leave = (): void => stage.remove();

const eased = (part: number) => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);

/** Goes to `spot` in a slight bow, as a hand does. */
export function goTo(spot: Spot): Promise<void> {
  const from = at;
  return glide(GLIDE_MS, (part) => {
    const gone = eased(part);
    const bow = 24 * Math.sin(gone * Math.PI);
    put({ x: from.x + (spot.x - from.x) * gone, y: from.y + (spot.y - from.y) * gone - bow });
  });
}

export const aim = (): Promise<void> => rest(AIM_MS);

/** Presses where it is, and has the ring of it spread while what was pressed goes on. */
export async function pressDown(): Promise<void> {
  if (!isActed()) return;
  await glide(PRESS_MS, (part) => {
    pointer.style.scale = String(1 - 0.18 * Math.sin(part * Math.PI));
  });
  void glide(RIPPLE_MS, (part) => {
    ripple.style.opacity = String(1 - part);
    ripple.style.scale = String(0.3 + part);
  });
}

const fade = (el: HTMLElement, to: 0 | 1) => {
  const from = Number(el.style.opacity);
  return glide(FADE_MS, (part) => {
    el.style.opacity = String(from + (to - from) * part);
  });
};

/** The caps of one press as this computer's keyboard has them: "⌘" and "L", or "Ctrl" and "L". */
function capsOf(chip: string, bound: KeyMap): string[] {
  const [, mods = "", cap = ""] = /^([⌃⌥⇧⌘]*)(.+)$/u.exec(pressOf(chip, bound)) ?? [];
  const names: Record<string, string> = isMac() ? {} : { "⌃": "Ctrl", "⌥": "Alt", "⌘": "Ctrl" };
  return [...[...mods].map((mod) => names[mod] ?? mod), written(cap, isMac(), bound)];
}

/** Shows the keys of `chip` and has them go down; it is time to press them then. */
export async function keyDown(chip: string, bound: KeyMap, isFirst: boolean): Promise<void> {
  if (!isActed()) return;
  keys.replaceChildren(
    ...capsOf(chip, bound).map((cap) => {
      const key = document.createElement("kbd");
      key.textContent = cap;
      return key;
    }),
  );
  delete keys.dataset.down;
  if (isFirst) await fade(keys, 1);
  await (isFirst ? rest(KEY_MS) : restOnHoldToo(NEXT_KEY_MS));
  keys.dataset.down = "";
}

export async function keyUp(isLast: boolean): Promise<void> {
  await (isLast ? rest : restOnHoldToo)(DOWN_MS);
  delete keys.dataset.down;
  if (!isLast) return;
  await rest(READ_KEY_MS);
  await fade(keys, 0);
}
