// What Claude does on the app's page, through Chromium's own protocol. The page can be out of sight, in a session you
// don't look at: keys and pictures reach it there, but the mouse doesn't, so a click is done in the page itself.

import type { WebContents } from "electron";
import { type AxNode, type PageText, pageText } from "./page-text.js";

/** How long the page has for one thing. A dialog of its own holds it up. */
const ANSWER_MS = 10_000;
/** How long what a step set off, such as another page, gets to be there. */
const SETTLE_MS = 5_000;
const QUIET_MS = 150;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page didn't answer in time: what it was asked may still have been done. */
export class NoAnswer extends Error {}

async function inTime<T>(doing: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new NoAnswer("The page doesn't answer. A dialog of its own may be open, which the user has to answer.")),
      ANSWER_MS,
    );
  });
  try {
    return await Promise.race([doing, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function command(contents: WebContents, method: string, params: object = {}): Promise<unknown> {
  const { debugger: control } = contents;
  if (!control.isAttached()) control.attach("1.3");
  return inTime(control.sendCommand(method, params));
}

export async function readPage(contents: WebContents): Promise<PageText> {
  const { nodes } = (await command(contents, "Accessibility.getFullAXTree")) as { nodes: AxNode[] };
  return pageText(nodes);
}

/** Clicks the element, as a mouse would where it shows. Returns why it can't, or where it was. Runs in the page. */
function clickHere(this: Node): string | { x: number; y: number; width: number; height: number } {
  const el = this instanceof Element ? this : this.parentElement;
  if (!el) return "It is no longer on the page.";
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  // A link over two lines has a box for each, and nothing of it in the middle of both.
  const box = [...el.getClientRects()].find(({ width, height }) => width > 0 && height > 0);
  if (!box) return "It doesn't show.";
  if (el.matches(":disabled")) return "It is disabled.";
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const root = el.getRootNode() as Document | ShadowRoot;
  const top = root.elementFromPoint(at.clientX, at.clientY);
  const reaches = !top || el.contains(top) || top.contains(el) || top.closest("label")?.control === el;
  if (!reaches) {
    const words = (top.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    return `Something else lies over it: <${top.localName}>${words && ` "${words}"`}.`;
  }
  const target = top && el.contains(top) ? top : el;
  const mouse = { ...at, bubbles: true, cancelable: true, composed: true, view: window, detail: 1 };
  const pointer = { ...mouse, pointerId: 1, pointerType: "mouse", isPrimary: true };
  target.dispatchEvent(new PointerEvent("pointerover", pointer));
  target.dispatchEvent(new MouseEvent("mouseover", mouse));
  target.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  if (target.dispatchEvent(new MouseEvent("mousedown", { ...mouse, buttons: 1 }))) {
    const takes = target.closest<HTMLElement>(
      "a[href], button, input, select, textarea, [tabindex], [contenteditable]",
    );
    takes?.focus({ preventScroll: true });
  }
  target.dispatchEvent(new PointerEvent("pointerup", pointer));
  target.dispatchEvent(new MouseEvent("mouseup", mouse));
  target.dispatchEvent(new MouseEvent("click", mouse));
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

/** Gives the field the keyboard with what it holds selected, to type over. Returns how to go on, or why it can't. */
function selectHere(this: Node): { next: "type" | "choose" | "set" } | string {
  const el = this instanceof HTMLElement ? this : this.parentElement;
  if (!el) return "It is no longer on the page.";
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  if (el.matches(":disabled, [readonly]")) return "It can't be changed.";
  if (el instanceof HTMLSelectElement) return { next: "choose" };
  el.focus({ preventScroll: true });
  if (el.matches("[type=date], [type=time], [type=month], [type=week], [type^=datetime], [type=color], [type=range]"))
    return { next: "set" };
  // What is typed goes to whatever has the keyboard, and a dialog can take it back.
  const active = (el.getRootNode() as Document | ShadowRoot).activeElement;
  if (active !== el && !(el.isContentEditable && active?.contains(el)))
    return "The page keeps the keyboard somewhere else.";
  const none = "[type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=file], [type=image]";
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !el.matches(none))) el.select();
  else if (el.isContentEditable) getSelection()?.selectAllChildren(el);
  else return "It takes no text.";
  return { next: "type" };
}

/** Picks a list's option by its name. Returns why it can't. */
function chooseHere(this: HTMLSelectElement, text: string): string | null {
  const options = [...this.options];
  const option = options.find((o) => o.label.trim() === text.trim() || o.value === text);
  if (!option) return `It has no option "${text}", only ${options.map((o) => `"${o.label}"`).join(", ")}.`;
  this.value = option.value;
  for (const type of ["input", "change"]) this.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  return null;
}

/** Sets a date, a colour or the like, which isn't typed. Returns why it can't. */
function setHere(this: HTMLInputElement, text: string): string | null {
  // Past React, which keeps the field's own setter to itself.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(this, text);
  if (this.value !== text) return `It doesn't take "${text}".`;
  for (const type of ["input", "change"]) this.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  return null;
}

/** Runs one of the functions above on the thing with this number, as if the user had asked for it. */
async function onNode<T>(contents: WebContents, number: number, fn: (...args: never[]) => T, ...args: string[]) {
  const { object } = (await command(contents, "DOM.resolveNode", { backendNodeId: number }).catch(() => ({}))) as {
    object?: { objectId?: string };
  };
  if (!object?.objectId) throw new Error("It is no longer on the page.");
  const said = (await command(contents, "Runtime.callFunctionOn", {
    functionDeclaration: fn.toString(),
    objectId: object.objectId,
    arguments: args.map((value) => ({ value })),
    returnByValue: true,
    userGesture: true,
  })) as { result: { value: T }; exceptionDetails?: { exception?: { description?: string } } };
  if (said.exceptionDetails) throw new Error(said.exceptionDetails.exception?.description ?? "The page stopped it.");
  return said.result.value;
}

/** How long the ring stays round what Claude clicked. */
const RING_MS = 1_000;
/** The page is the app's own, so its ring is one colour in both themes: Mocha's `--claude`. */
const RING = { r: 203, g: 166, b: 247, a: 1 };

/** Draws a ring over the page, which the page knows nothing of. */
async function ring(contents: WebContents, { x, y, width, height }: DOMRectInit): Promise<void> {
  const [left, top] = [(x ?? 0) - 4, (y ?? 0) - 4];
  const [right, bottom] = [left + (width ?? 0) + 8, top + (height ?? 0) + 8];
  await command(contents, "DOM.enable");
  await command(contents, "Overlay.enable");
  await command(contents, "Overlay.highlightQuad", {
    quad: [left, top, right, top, right, bottom, left, bottom],
    color: { ...RING, a: 0.15 },
    outlineColor: RING,
  });
  setTimeout(() => {
    // Only a drawing: a page that went meanwhile took it along.
    if (!contents.isDestroyed()) command(contents, "Overlay.hideHighlight").catch(() => undefined);
  }, RING_MS).unref();
}

export async function click(contents: WebContents, number: number): Promise<void> {
  const said = await onNode(contents, number, clickHere);
  if (typeof said === "string") throw new Error(said);
  // The click is done, also when it took the page away before the ring was drawn.
  await ring(contents, said).catch(() => undefined);
}

export async function fill(contents: WebContents, number: number, text: string): Promise<void> {
  const said = await onNode(contents, number, selectHere);
  if (typeof said === "string") throw new Error(said);
  if (said.next === "type") {
    if (text === "") await press(contents, "Backspace");
    else await command(contents, "Input.insertText", { text });
    return;
  }
  const wrong = await onNode(contents, number, said.next === "choose" ? chooseHere : setHere, text);
  if (wrong !== null) throw new Error(wrong);
}

const KEYS: Record<string, { code: number; text?: string; key?: string }> = {
  ...{ Enter: { code: 13, text: "\r" }, Tab: { code: 9 }, Escape: { code: 27 }, Backspace: { code: 8 } },
  ...{ Space: { code: 32, text: " ", key: " " }, PageUp: { code: 33 }, PageDown: { code: 34 }, End: { code: 35 } },
  ...{ Home: { code: 36 }, ArrowLeft: { code: 37 }, ArrowUp: { code: 38 }, ArrowRight: { code: 39 } },
  ...{ ArrowDown: { code: 40 }, Delete: { code: 46 } },
};

export async function press(contents: WebContents, said: string): Promise<void> {
  const name = said.replace(/^Shift\+/, "");
  const its = KEYS[name];
  if (!its) throw new Error(`There is no key "${said}" to press.`);
  const { code, text, key = name } = its;
  const event = { key, code: name, windowsVirtualKeyCode: code, modifiers: said === name ? 0 : 8 };
  await command(contents, "Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...event, text });
  await command(contents, "Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** Waits until a step's own page, or what it asked for, is there. */
export async function settled(contents: WebContents): Promise<void> {
  const until = Date.now() + SETTLE_MS;
  do await wait(QUIET_MS);
  while (!contents.isDestroyed() && contents.isLoading() && Date.now() < until);
}

/** The page's look at its own size, however small the pane shows it, and no wider than `width`: a PNG in base64. */
export async function look(contents: WebContents, width: number): Promise<string> {
  const { cssLayoutViewport: view, layoutViewport: drawn } = (await command(contents, "Page.getLayoutMetrics")) as {
    cssLayoutViewport: { pageX: number; pageY: number; clientWidth: number; clientHeight: number };
    layoutViewport: { clientWidth: number };
  };
  // The picture is in the screen's own pixels, two or more for each of the page's on many.
  const pixels = drawn.clientWidth / view.clientWidth;
  const clip = {
    ...{ x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight },
    scale: Math.min(1, width / view.clientWidth) / pixels,
  };
  // A page out of sight draws nothing unless something follows what it draws.
  contents.beginFrameSubscription(() => undefined);
  try {
    return ((await command(contents, "Page.captureScreenshot", { format: "png", clip })) as { data: string }).data;
  } finally {
    if (!contents.isDestroyed()) contents.endFrameSubscription();
  }
}
