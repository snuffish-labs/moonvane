// One terminal as the window draws it: xterm.js with MoonVane's colours, font and keys (plan LD6).

import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { type ITheme, Terminal as Xterm } from "@xterm/xterm";
import type { TerminalSize } from "../../shared/terminal.js";
import { isKey } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { isMac, terminalKeeps } from "../keys.js";
import { role } from "../role-colour.js";
import "@xterm/xterm/css/xterm.css";

/** The sixteen colours a program picks from, in its order, by their roles. Bright ones look like the plain ones. */
const EIGHT = ["--line-control", "--error", "--done", "--waiting", "--working", "--primary-mauve", "--info", "--fg-2"];
const NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;

export function theme(): ITheme {
  const plain = Object.fromEntries(NAMES.map((name, i) => [name, role(EIGHT[i] ?? "--fg")]));
  const bright = Object.fromEntries(
    NAMES.map((name, i) => [`bright${name[0]?.toUpperCase()}${name.slice(1)}`, role(EIGHT[i] ?? "--fg")]),
  );
  return {
    ...{ ...plain, ...bright, brightBlack: role("--fg-3"), brightWhite: role("--fg") },
    ...{ background: role("--surface"), foreground: role("--fg"), cursor: role("--fg") },
    ...{ cursorAccent: role("--surface"), selectionBackground: role("--pick-surface") },
    ...{ scrollbarSliderBackground: role("--scroll-thumb"), scrollbarSliderHoverBackground: role("--scroll-thumb-on") },
    ...{ scrollbarSliderActiveBackground: role("--scroll-thumb-on") },
  };
}

/** The numbers of the 256 colours that a server's view draws in (`src/server/view/text.ts`), and their roles here. */
const VIEW_ROLES: Record<number, string> = {
  ...{ 234: "--surface-raised", 236: "--surface-high", 238: "--surface-high", 189: "--fg", 146: "--fg-2" },
  ...{ 216: "--waiting", 111: "--working", 151: "--done", 211: "--error", 183: "--primary-mauve" },
};
const PLAIN = 16;

/** The theme of a server's view: on the page's own ground, in the colours that the page has. */
export function serverTheme(): ITheme {
  const extendedAnsi: string[] = [];
  for (const [number, name] of Object.entries(VIEW_ROLES)) extendedAnsi[Number(number) - PLAIN] = role(name);
  return { ...theme(), background: role("--surface-raised"), cursorAccent: role("--surface-raised"), extendedAnsi };
}

/** What the tokens' colours follow in the system. */
const SYSTEM = ["(prefers-color-scheme: dark)", "(prefers-contrast: more)", "(forced-colors: active)"];

/** Calls `fn` each time the theme, the accent or the contrast may have changed. */
function onLook(fn: () => void): () => void {
  const system = SYSTEM.map((query) => matchMedia(query));
  for (const asked of system) asked.addEventListener("change", fn);
  const styles = new MutationObserver(fn);
  styles.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
  return () => {
    for (const asked of system) asked.removeEventListener("change", fn);
    styles.disconnect();
  };
}

/** What is selected in a terminal, else the lines in sight. */
export function textOf(term: Xterm): string {
  if (term.hasSelection()) return term.getSelection().trimEnd();
  const { active } = term.buffer;
  let text = "";
  for (let row = active.viewportY; row < active.viewportY + term.rows; row++) {
    const line = active.getLine(row);
    if (!line) break;
    // A line too long for the terminal goes on in the next row.
    text += `${line.isWrapped || text === "" ? "" : "\n"}${line.translateToString(true)}`;
  }
  return text.trim();
}

/** Copies what is selected; with nothing selected, the clipboard keeps what it has. */
export function copy(term: Xterm): void {
  if (term.hasSelection()) void navigator.clipboard.writeText(term.getSelection());
}

function made(box: HTMLElement, colours: () => ITheme): Xterm {
  const style = getComputedStyle(box);
  // A plain click may be the start of a selection. The words of a link can name another address than its own.
  const activate = (e: MouseEvent, uri: string) => {
    if (isMac() ? e.metaKey : e.ctrlKey) window.open(uri, "_blank", "noreferrer,noopener");
  };
  const hover = (_e: MouseEvent, uri: string) => {
    box.title = uri;
  };
  const leave = () => box.removeAttribute("title");
  const term = new Xterm({
    ...{ fontFamily: style.fontFamily, fontSize: Number.parseFloat(style.fontSize), lineHeight: 1.2 },
    ...{ theme: colours(), minimumContrastRatio: 4.5, scrollback: 5_000 },
    linkHandler: { activate, hover, leave },
  });
  term.loadAddon(new WebLinksAddon(activate, { hover, leave }));
  return term;
}

/** What a terminal answers a program that asks what it is, where its cursor is or which colours it has. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: an answer starts with Escape.
const ANSWER = /^\x1b(?:[\]P]|\[[?>]?[\d;]*\$?[cnRy])/;

/** The keys of `box`: the program's stay in it, and the window's go on to the window. */
function shareKeys(box: HTMLElement, term: Xterm, leaves: (e: KeyboardEvent, mac: boolean) => boolean): void {
  const mac = isMac();
  const programs = (e: KeyboardEvent) => terminalKeeps(e, mac) && !leaves(e, mac);
  term.attachCustomKeyEventHandler((e) => {
    // Ctrl⇧C elsewhere, where Ctrl C ends the program. The Mac's ⌘C is the menu's.
    if (!mac && e.type === "keydown" && e.ctrlKey && e.shiftKey && e.code === "KeyC") {
      e.preventDefault();
      copy(term);
    }
    return programs(e);
  });
  box.addEventListener("keydown", (e) => {
    if (programs(e)) e.stopPropagation();
  });
}

/** How a terminal is drawn. `leaves`: a key that takes you out of it, so it isn't the program's. */
type Look = { colours: () => ITheme; leaves: (e: KeyboardEvent, mac: boolean) => boolean };

/**
 * Draws terminal `id` in `box`, or an empty one until there is one. `onSize` hears how much fits in it, at once and
 * after each change. `isNew`: no page has drawn it before.
 */
export function drawTerminal(
  box: HTMLElement,
  id: string | null,
  isNew: boolean,
  on: { onSize: (size: TerminalSize) => void; onError: (err: unknown) => void },
  { colours, leaves }: Look = { colours: theme, leaves: (e, mac) => isKey(e, "session.shell", mac) },
): { term: Xterm; end: () => void } {
  const { terminal } = bridge();
  const term = made(box, colours);
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(box);
  shareKeys(box, term, leaves);
  // xterm hides its scrollbar until the pointer comes; terminal.css shows it for as long as there is more above.
  const more = () => box.toggleAttribute("data-scrolls", term.buffer.active.baseY > 0);
  for (const on of [term.onWriteParsed, term.onResize, term.buffer.onBufferChange]) on(more);
  more();
  let size = "";
  const measure = () => {
    // One that isn't in sight has no room, and keeps the size it had.
    if (box.offsetWidth === 0) return;
    fit.fit();
    const now = { cols: term.cols, rows: term.rows };
    if (size === `${now.cols}x${now.rows}`) return;
    size = `${now.cols}x${now.rows}`;
    on.onSize(now);
    if (id !== null) terminal.resize(id, now).catch(on.onError);
  };
  measure();
  const room = new ResizeObserver(measure);
  room.observe(box);
  const offLook = onLook(() => {
    term.options.theme = colours();
  });
  let offShow: () => void = () => undefined;
  if (id !== null) {
    // What it wrote before may hold a program's questions to the terminal. They were answered then, or are too old: the
    // program would take the answer for something you typed.
    let isOld = !isNew;
    term.onData((text) => (isOld && ANSWER.test(text)) || terminal.write(id, text).catch(on.onError));
    offShow = terminal.show(
      id,
      (text, owed) =>
        term.write(text, () => {
          isOld = false;
          if (owed > 0) terminal.read(id, owed).catch(on.onError);
        }),
      on.onError,
    );
  }
  return {
    term,
    end: () => {
      offShow();
      offLook();
      room.disconnect();
      term.dispose();
    },
  };
}
