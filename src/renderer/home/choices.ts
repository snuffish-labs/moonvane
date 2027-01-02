import type { PermissionMode } from "@moonvane/core/protocol";

/**
 * Claude Code's modes, each with what it changes about approval cards: `says` in home's menu, `note` on hover. With none picked, a session starts
 * in the mode from the user's Claude Code settings, which the lists call "Default mode".
 */
export const MODES: { value: PermissionMode; label: string; says: string; note: string }[] = [
  {
    value: "default",
    label: "Ask first",
    says: "an approval card for each change",
    note: "Every tool that changes something asks with an approval card.",
  },
  {
    value: "acceptEdits",
    label: "Accept edits",
    says: "file edits run, other tools still ask",
    note: "File edits run without an approval card. Other tools still ask.",
  },
  {
    value: "plan",
    label: "Plan",
    says: "plans, and changes no files",
    note: "Claude plans and does not change files.",
  },
  {
    value: "auto",
    label: "Auto",
    says: "only risky tools ask",
    note: "A classifier approves most tools without a card. Only risky ones still ask.",
  },
];

/**
 * The models a session can start with, as Claude Code's aliases; null keeps the one from the user's settings, shown as the
 * model that is (`defaultModel`) once main knows. `note` is what home's menu says of each.
 */
export const MODELS: { value: string | null; label: string; note: string }[] = [
  { value: null, label: "Default model", note: "from your Claude Code settings" },
  { value: "opus", label: "Opus", note: "for complex work" },
  { value: "sonnet", label: "Sonnet", note: "faster" },
  { value: "haiku", label: "Haiku", note: "fastest" },
];

/** The models an Antigravity session can start with; null keeps Antigravity's own default model. */
export const ANTIGRAVITY_MODELS: { value: string | null; label: string; note: string }[] = [
  { value: null, label: "Default model", note: "from your Antigravity settings" },
  { value: "gemini-3-pro", label: "Gemini 3 Pro", note: "for complex work" },
  { value: "gemini-3-flash", label: "Gemini 3 Flash", note: "faster" },
];

/** Plans that get a number key. */
export const KEYED_PLANS = 4;
