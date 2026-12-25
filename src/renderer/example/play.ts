// Plays a demonstration's steps in the example (plan TR7): does what a person would do, with the keys and controls the
// app really has, and holds each step to what it says must show. So it is also what tells that a demonstration is right.

import { DEFAULT_KEY_MAP, type KeyMap } from "../../shared/key-map.js";
import { UNREAD_MS } from "../chat/answer-key.js";
import { isMac } from "../keys.js";
import type { Act, Shown, Step } from "../tour/features/demonstration.js";
import { focused, pointAt } from "./focus.js";

/** How long what a step needs, or says must show, is waited for. */
const MOST_WAIT_MS = 4000;
const LOOK_MS = 25;
/** Between two things done, for the app to draw the first. */
const BEAT_MS = 80;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
/** Drawn where it can be seen, which text for a screen reader alone isn't: that is in a box of one pixel. */
function isShown(el: Element): boolean {
  const { width, height } = el.getBoundingClientRect();
  return width > 1 && height > 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}

/** An element's text without its key chips. */
function wordsOf(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  for (const chip of copy.querySelectorAll("kbd")) chip.remove();
  return plain(copy.textContent);
}

/** What a control is called, as a screen reader has it. */
function nameOf(el: Element): string {
  const label = el.getAttribute("aria-label");
  if (label) return plain(label);
  const by = el.getAttribute("aria-labelledby");
  if (by)
    return plain(
      by
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" "),
    );
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const labels = [...(el.labels ?? [])].map(wordsOf).join(" ");
    return labels || plain(el.getAttribute("placeholder"));
  }
  return wordsOf(el) || plain(el.getAttribute("title") ?? el.getAttribute("alt"));
}

const CONTROLS = "button, a[href], label, input, textarea, select, summary, img[alt], [role], [tabindex]";

/** The shown element among `among` that is called `name`, or else the first whose name starts with it. */
function called(name: string, among: string, within: ParentNode = document): HTMLElement | undefined {
  const all = [...within.querySelectorAll<HTMLElement>(among)].filter(isShown).map((el) => ({ el, is: nameOf(el) }));
  return (all.find((c) => c.is === name) ?? all.find((c) => c.is.startsWith(name)))?.el;
}

/** The innermost shown element that has `text`, also when it is in several parts. */
function withText(text: string, within: Element = document.body): Element | undefined {
  if (!plain(within.textContent).includes(text)) return undefined;
  const inside = [...within.children].filter((child) => plain(child.textContent).includes(text));
  if (inside.length === 0) return isShown(within) ? within : undefined;
  for (const child of inside) {
    const found = withText(text, child);
    if (found) return found;
  }
  return undefined;
}

const PICKED = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current], :checked';

function find(shown: Shown): Element | undefined {
  if (typeof shown !== "string") {
    if ("gone" in shown) return find(shown.gone) ? undefined : document.body;
    const picked = [...document.querySelectorAll(PICKED)];
    // A picked option may be hidden behind the label that draws it.
    return picked.find((el) =>
      [el, el.closest("label")].some((on) => on && isShown(on) && nameOf(on).startsWith(shown.picked)),
    );
  }
  const field = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")];
  return withText(shown) ?? field.find((f) => plain(f.value || f.placeholder).includes(shown) && isShown(f));
}

/** What `look` finds, once it does; throws `missing` when it never does. */
async function until<T>(look: () => T | undefined, missing: string): Promise<T> {
  const last = performance.now() + MOST_WAIT_MS;
  for (;;) {
    const found = look();
    if (found !== undefined) return found;
    if (performance.now() > last) throw new Error(missing);
    await wait(LOOK_MS);
  }
}

const NAMED: Record<string, string> = {
  ...{ "↵": "Enter", Esc: "Escape", Tab: "Tab", Space: " ", "⌫": "Backspace" },
  ...{ "↑": "ArrowUp", "↓": "ArrowDown", "←": "ArrowLeft", "→": "ArrowRight" },
};

/** One press as the browser would tell it: "⇧⌘P", "J" for the letter alone, "⇧R" with Shift. */
function keyEvent(chip: string, keys: KeyMap): KeyboardEventInit {
  const bound = chip.replace(/^\{(leader|hints|command)\}$/, (_, key: keyof KeyMap) => keys[key]);
  const [, mods = "", cap = ""] = /^([⌃⌥⇧⌘]*)(.+)$/u.exec(bound) ?? [];
  const shiftKey = mods.includes("⇧");
  const command = mods.includes("⌘");
  const code = /^[a-z]$/i.test(cap) ? `Key${cap.toUpperCase()}` : /^\d$/.test(cap) ? `Digit${cap}` : "";
  return {
    ...{ bubbles: true, cancelable: true, composed: true, shiftKey, altKey: mods.includes("⌥"), code },
    ...{ metaKey: command && isMac(), ctrlKey: mods.includes("⌃") || (command && !isMac()) },
    key: NAMED[cap] ?? (shiftKey ? cap.toUpperCase() : cap.toLowerCase()),
  };
}

/** Presses a key where the focus is, and does what the browser does with it there when the app leaves it to that. */
function press(init: KeyboardEventInit): void {
  const on = focused();
  const isLeft = on.dispatchEvent(new KeyboardEvent("keydown", init));
  if (isLeft && on instanceof HTMLElement) {
    const isButton = on.matches("button, summary, a[href]");
    if (isButton && (init.key === "Enter" || (init.key === " " && !on.matches("a")))) on.click();
    else if (init.key === "Enter" && on instanceof HTMLInputElement) on.form?.requestSubmit();
  }
  on.dispatchEvent(new KeyboardEvent("keyup", init));
}

/** Moves the pointer onto `el`; what a mouse event there says of itself. */
function point(el: HTMLElement) {
  el.scrollIntoView({ block: "nearest" });
  const box = el.getBoundingClientRect();
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const init = { bubbles: true, cancelable: true, composed: true, view: window, ...at };
  const pointer = { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true };
  pointAt(el);
  el.dispatchEvent(new PointerEvent("pointerover", pointer));
  el.dispatchEvent(new MouseEvent("mouseover", init));
  el.dispatchEvent(new PointerEvent("pointermove", pointer));
  el.dispatchEvent(new MouseEvent("mousemove", init));
  return { init, pointer };
}

/** Presses the mouse on `el`, for the `nth` time in a row. */
function click(el: HTMLElement, nth = 1): void {
  const { init, pointer } = point(el);
  const mouse = { ...init, detail: nth };
  el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  if (el.dispatchEvent(new MouseEvent("mousedown", { ...mouse, buttons: 1 })))
    el.closest<HTMLElement>("button, a[href], input, textarea, select, summary, [tabindex]")?.focus();
  el.dispatchEvent(new PointerEvent("pointerup", pointer));
  el.dispatchEvent(new MouseEvent("mouseup", mouse));
  el.dispatchEvent(new MouseEvent("click", mouse));
  // A click on a field's label is a click on the field, and only a trusted one gives it the focus.
  if (el instanceof HTMLLabelElement) el.control?.focus();
}

function clickTwice(el: HTMLElement): void {
  click(el);
  click(el, 2);
  el.dispatchEvent(new MouseEvent("dblclick", { ...point(el).init, detail: 2 }));
}

function openMenu(el: HTMLElement): void {
  const { init } = point(el);
  el.dispatchEvent(new MouseEvent("contextmenu", { ...init, button: 2, buttons: 2 }));
}

/** Selects `text` in `el` as a drag of the mouse over it does; the whole of `el` when it stands in several parts. */
function select(text: string, el: Element): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const from = node.textContent?.indexOf(text) ?? -1;
    if (from < 0) continue;
    range.setStart(node, from);
    range.setEnd(node, from + text.length);
    break;
  }
  const { init, pointer } = point(el as HTMLElement);
  el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  el.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  el.dispatchEvent(new PointerEvent("pointerup", pointer));
  el.dispatchEvent(new MouseEvent("mouseup", init));
}

function write(text: string): void {
  const field = focused();
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement))
    throw new Error("No field was open to write in.");
  // React keeps a field's value itself, and hears of a new one only when it is set past what it put on the element.
  const own = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(own, "value")?.set?.call(field, text);
  field.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
}

/**
 * The leader, hint and command line keys for these steps: as they are bound, but the first ones where a step presses the
 * same letter for something else, since the window would take that press for itself.
 */
export function keysFor(steps: readonly Step[], keys: KeyMap): KeyMap {
  const pressed = steps.flatMap(({ does }) => does.flatMap((one) => ("press" in one ? one.press.split(" ") : [])));
  return Object.values(keys).some((key) => pressed.includes(key.toUpperCase())) ? DEFAULT_KEY_MAP : keys;
}

/** What the example has for its steps: the keys as they are bound, and what can happen from outside the window. */
export type Stage = { keys: KeyMap; happens: Record<string, () => void> };

/** Does something to the control `name`, once it is there. */
async function on(name: string, region: string | undefined, then: (el: HTMLElement) => unknown): Promise<void> {
  const control = () => {
    const within = region === undefined ? document : called(region, "[aria-label], [aria-labelledby]");
    return within && called(name, CONTROLS, within);
  };
  await then(await until(control, `“${name}” wasn't there to click.`));
}

async function pressAll(chips: string, keys: KeyMap): Promise<void> {
  for (const chip of chips.split(" ")) {
    // The app takes no answer to a card that has just come, as nobody has read it.
    if (chip === "⌘↵") await wait(UNREAD_MS);
    press(keyEvent(chip, keys));
    await wait(BEAT_MS);
  }
}

/** Types what the hint nearest to `el`'s corner says. Which letters those are goes by all that is in sight. */
async function typeHint(el: HTMLElement, keys: KeyMap): Promise<void> {
  const { x, y } = el.getBoundingClientRect();
  const away = (hint: HTMLElement) =>
    Math.hypot(Number.parseFloat(hint.style.left) - x, Number.parseFloat(hint.style.top) - y);
  const [nearest] = [...document.querySelectorAll<HTMLElement>(".kd-hint")].sort((a, b) => away(a) - away(b));
  if (!nearest) throw new Error("No hints were there to type.");
  await pressAll([...plain(nearest.textContent)].join(" "), keys);
}

async function act(does: Act, { keys, happens }: Stage): Promise<void> {
  if ("press" in does) await pressAll(does.press, keys);
  else if ("click" in does) await on(does.click, does.in, does.twice ? clickTwice : click);
  else if ("point" in does) await on(does.point, does.in, point);
  else if ("menu" in does) await on(does.menu, does.in, openMenu);
  else if ("hint" in does) await on(does.hint, does.in, (el) => typeHint(el, keys));
  else if ("select" in does) {
    const { select: text } = does;
    select(text, await until(() => withText(text), `“${text}” wasn't there to select.`));
  } else if ("write" in does) write(does.write);
  else {
    const happen = happens[does.happens];
    if (!happen) throw new Error(`Nothing is called “${does.happens}”.`);
    happen();
  }
  await wait(BEAT_MS);
}

function wordsFor(shown: Shown): string {
  if (typeof shown === "string") return `“${shown}” didn't show.`;
  return "gone" in shown ? `“${shown.gone}” didn't leave.` : `“${shown.picked}” wasn't picked.`;
}

/** Plays one step, and ends once what it shows is there; throws in words for the user what was missing. */
export async function play({ does, shows }: Step, stage: Stage): Promise<void> {
  // Else the step would pass without having done anything.
  if (does.length > 0 && find(shows)) throw new Error(`What it should show was there before it.`);
  for (const one of does) await act(one, stage);
  const there = await until(() => find(shows), wordsFor(shows));
  there.scrollIntoView({ block: "nearest" });
}
