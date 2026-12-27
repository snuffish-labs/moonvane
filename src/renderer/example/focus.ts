// The focus inside an example (plan TR7). The browser keeps a frame from taking the keyboard by itself, and with that
// from giving focus to anything in it (decision 1750). The app moves its focus with nearly every key, so while the
// keyboard is elsewhere the example has a focus of its own: what the app focuses is `document.activeElement`, hears the
// events of it and looks focused. Once the user goes into the example, the focus is the real one again.
//
// The pointer is the same: a demonstration moves none, so what it rests on is marked here and drawn as under a real one.

const { focus: realFocus, blur: realBlur } = HTMLElement.prototype;
const realActive = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")?.get;

const ATTRIBUTE = "data-focused";
let held: HTMLElement | null = null;
/** Whether the last thing done was a press of the mouse, after which only a field shows its focus. */
let pointed = false;

const canFocus = (el: HTMLElement) =>
  (el.tabIndex >= 0 || el.hasAttribute("tabindex") || el.isContentEditable) &&
  !el.matches(":disabled") &&
  el.checkVisibility({ visibilityProperty: true });

const tell = (el: Element | null, types: readonly [string, string], other: Element | null) => {
  const [own, bubbling] = types;
  el?.dispatchEvent(new FocusEvent(own, { relatedTarget: other, composed: true }));
  el?.dispatchEvent(new FocusEvent(bubbling, { relatedTarget: other, composed: true, bubbles: true }));
};

function move(to: HTMLElement | null): void {
  const from = held?.isConnected ? held : null;
  held?.removeAttribute(ATTRIBUTE);
  held = null;
  tell(from, ["blur", "focusout"], to);
  if (!to) return;
  held = to;
  wearStates();
  to.setAttribute(ATTRIBUTE, pointed && !to.matches("input, textarea, [contenteditable]") ? "pressed" : "visible");
  tell(to, ["focus", "focusin"], from);
}

const POINTED = "data-pointed";

/** Has what is under `el`'s place look as it does with the pointer on it; nothing with null. */
export function pointAt(el: Element | null): void {
  for (const was of document.querySelectorAll(`[${POINTED}]`)) was.removeAttribute(POINTED);
  wearStates();
  for (let on = el; on; on = on.parentElement) on.setAttribute(POINTED, "");
}

const seen = new WeakSet<CSSStyleSheet>();

/** Each state as a style sheet writes it, or the example's own. `:is` weighs as much as the state alone does. */
const OWN: Record<string, string> = {
  ":hover": `:is(:hover, [${POINTED}])`,
  ":focus": `:is(:focus, [${ATTRIBUTE}])`,
  ":focus-visible": `:is(:focus-visible, [${ATTRIBUTE}="visible"])`,
  ":focus-within": `:is(:focus-within, [${ATTRIBUTE}], :has([${ATTRIBUTE}]))`,
};

/** Has each rule that looks for a focus, or for the pointer, take the example's own for it too. */
function takeStates({ cssRules }: CSSStyleSheet | CSSGroupingRule | CSSStyleRule): void {
  for (const rule of cssRules) {
    if (rule instanceof CSSStyleRule)
      rule.selectorText = rule.selectorText.replace(
        /:(?:hover|focus(?:-visible|-within)?)(?![\w-])/g,
        (s) => OWN[s] ?? s,
      );
    if (rule instanceof CSSStyleRule || rule instanceof CSSGroupingRule) takeStates(rule);
  }
}

/** Has the style sheets loaded so far draw the example's own focus and pointer too. */
function wearStates(): void {
  for (const sheet of document.styleSheets) {
    if (seen.has(sheet)) continue;
    seen.add(sheet);
    takeStates(sheet);
  }
}

/** What has the focus in the example, its own or the real one. */
export const focused = (): Element => document.activeElement ?? document.body;

/** Gives the page a focus of its own. Before the app starts, as its views take what they need of `document` then. */
export function installFocus(): void {
  if (!realActive) throw new Error("This browser has no document.activeElement to stand in for");
  const active = (): Element | null => realActive.call(document);
  Object.defineProperty(document, "activeElement", {
    configurable: true,
    get: () => (held?.isConnected ? held : active()),
  });
  document.hasFocus = () => true;
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    realFocus.call(this, options);
    if (active() === this) {
      if (held !== this) move(null);
      return;
    }
    if (held === this || !canFocus(this)) return;
    if (!options?.preventScroll) this.scrollIntoView({ block: "nearest" });
    move(this);
  };
  HTMLElement.prototype.blur = function (this: HTMLElement) {
    realBlur.call(this);
    if (held === this) move(null);
  };
  // Both are heard for what the user does and for what a demonstration does.
  window.addEventListener("pointerdown", () => (pointed = true), true);
  window.addEventListener("keydown", () => (pointed = false), true);
  window.addEventListener("pointermove", (e) => e.isTrusted && pointAt(null), true);
  // The user is in the example now, so what had its focus gets the real one.
  window.addEventListener("focus", (e) => {
    if (!e.isTrusted || !held) return;
    const was = held;
    realFocus.call(was);
    if (active() !== was) return;
    was.removeAttribute(ATTRIBUTE);
    held = null;
  });
  window.addEventListener(
    "focusin",
    (e) => {
      if (!e.isTrusted || !held || e.target === held) return;
      held.removeAttribute(ATTRIBUTE);
      held = null;
    },
    true,
  );
}
