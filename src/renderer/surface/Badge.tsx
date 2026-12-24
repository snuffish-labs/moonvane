import type { ReactNode } from "react";
import { Icon } from "./Icon.js";

/** The tone of words tests and pull requests use for how something went, for a badge Claude gave none. */
const TONE_OF: Record<string, string> = {
  done: "ok",
  pass: "ok",
  passed: "ok",
  merged: "ok",
  running: "accent",
  queued: "warn",
  waiting: "warn",
  pending: "warn",
  warn: "warn",
  fail: "danger",
  failed: "danger",
  blocked: "danger",
  error: "danger",
};

export const toneOfWord = (word: string): string | undefined => TONE_OF[word.toLowerCase()];

/** A tone's glyph, so how something went doesn't rest on colour alone. Accent and no tone say nothing of that. */
const GLYPH: Record<string, string> = { ok: "check", warn: "clock", danger: "x" };

/** A warning isn't something that waits, though the two share a tone. */
const glyphOf = (tone: string, word: ReactNode): string | undefined =>
  tone === "warn" && typeof word === "string" && /^warn(ing)?$/i.test(word) ? "triangle-alert" : GLYPH[tone];

/** A badge that says how something stands, with its tone's glyph. */
export function Badge({ tone, children, ...rest }: { tone?: string | undefined; children: ReactNode }) {
  const shown = tone ?? (typeof children === "string" ? toneOfWord(children) : undefined);
  const glyph = shown === undefined ? undefined : glyphOf(shown, children);
  return (
    <span className="kd-surf-badge" {...rest} data-tone={shown}>
      {glyph && <Icon name={glyph} />}
      {children}
    </span>
  );
}
