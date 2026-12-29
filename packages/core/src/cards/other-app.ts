// Which app of the computer's a call of Claude's is about (plan CU2), and what its card says. An app is allowed by itself:
// a card for the tool alone would cover every app.

import type { Kind, OtherApp } from "../protocol.js";
import { OPEN_OTHER_APP_TOOL, USE_OTHER_APP_TOOL } from "../protocol.js";

/** Ids, and beginnings of ids that end in a dot. Allowing one of these allows any command, so its card says so. */
const RUNS_COMMANDS = [
  ...["com.apple.terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "net.kovidgoyal.kitty"],
  ...["org.alacritty", "com.github.wez.wezterm", "dev.warp."],
  ...[
    "com.microsoft.vscode",
    "com.microsoft.vscodeinsiders",
    "com.vscodium",
    "com.jetbrains.",
    "com.apple.dt.xcode",
    "dev.zed.",
  ],
  ...["com.apple.scripteditor2", "com.apple.automator", "com.apple.shortcuts", "com.apple.finder"],
  ...["com.google.antigravity", "com.google.antigravity-ide", "com.google.android.studio", "co.zeit.hyper"],
  // Cursor's id is one that its packager made up; Windsurf's is its maker's older name.
  ...[
    "com.todesktop.230313mzl4w4u92",
    "com.exafunction.windsurf",
    "com.sublimetext.",
    "org.vim.macvim",
    "org.gnu.emacs",
  ],
  ...["com.anthropic.", "com.openai."],
];

const runsCommands = (id: string): boolean => {
  const given = id.toLowerCase();
  return RUNS_COMMANDS.some((one) => (one.endsWith(".") ? given.startsWith(one) : given === one));
};

/** The app a call names; null for any other tool, and for one that doesn't name it whole. */
function otherAppIn(tool: string, { id, name }: Record<string, unknown>): OtherApp | null {
  if (tool !== OPEN_OTHER_APP_TOOL && tool !== USE_OTHER_APP_TOOL) return null;
  return typeof id === "string" && typeof name === "string" && id && name ? { id, name } : null;
}

/** Where the app is, when a call that opens it says so: another copy can have the same id and name. */
const pathIn = (tool: string, { path }: Record<string, unknown>): string | null =>
  tool === OPEN_OTHER_APP_TOOL && typeof path === "string" ? path : null;

/** What the card says of the app that a call is about, over anything else; null for any other call. */
export function otherAppLine(tool: string, input: Record<string, unknown>): string | null {
  const app = otherAppIn(tool, input);
  if (!app) return null;
  if (tool === USE_OTHER_APP_TOOL) return `In ${app.name} (${app.id}):`;
  return [app.id, pathIn(tool, input)].filter((line) => line !== null).join("\n");
}

/** What the card of a call that opens an app says beside its buttons; null for any other call. */
export function openingOf(tool: string, input: Record<string, unknown>): (OtherApp & { runsCommands?: true }) | null {
  const app = tool === OPEN_OTHER_APP_TOOL ? otherAppIn(tool, input) : null;
  return app && { ...app, ...(runsCommands(app.id) && { runsCommands: true }) };
}

/** The app that a call clicks and types in; null for any other call. */
export const usesOf = (tool: string, input: Record<string, unknown>): OtherApp | null =>
  tool === USE_OTHER_APP_TOOL ? otherAppIn(tool, input) : null;

/** What Always covers: opening that one app, or clicks and keys in it. */
export function otherAppKind(tool: string, input: Record<string, unknown>): Kind | null {
  const app = otherAppIn(tool, input);
  if (!app) return null;
  const what = tool === OPEN_OTHER_APP_TOOL ? "opening" : "clicks and keys in";
  const path = pathIn(tool, input);
  // By all that the card said: main does nothing in an app whose own name is another.
  const key = JSON.stringify(["other-app", tool, app.id.toLowerCase(), app.name, ...(path === null ? [] : [path])]);
  return { key, text: `${what} ${app.name} (${app.id})${path === null ? "" : ` at ${path}`}` };
}
