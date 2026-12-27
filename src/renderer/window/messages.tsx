// The status bar's earlier messages (issue 337): each one stays for this run of the app, and a click on the status bar,
// Space e, :messages or the palette lists them, newest first.
import { useCallback, useEffect, useState } from "react";

/** A message the status bar said, and when. */
export interface StatusMessage {
  text: string;
  at: number;
}

/** Tells you what happened, so it leaves the bar by itself; the list keeps it (issue 1868). */
export type News = { news: string };

/** A plain string stays until something replaces it: what failed, what waits for you, or what is still going on. */
export type Say = (said: string | News) => void;

/** How long news stands in the status bar, in milliseconds. */
export const NEWS_STANDS = 10_000;

/** How many messages the list keeps; older ones go. */
export const KEPT_MESSAGES = 200;

/** Asks the window to open the list, from outside it: the palette's command. */
export const OPEN_MESSAGES = "kd-open-messages";

/** The list with `text` said at `at` put first, and the oldest gone past KEPT_MESSAGES. */
export function remember(list: readonly StatusMessage[], text: string, at: number): StatusMessage[] {
  return [{ text, at }, ...list].slice(0, KEPT_MESSAGES);
}

const textOf = (said: string | News | null) => (typeof said === "object" && said ? said.news : said);

/**
 * The status bar's message, its earlier ones, and how to say one; null clears the bar and keeps the list as it is, and
 * `over` clears it only while it still says that. `say` keeps its identity, as a state setter does, since effects
 * depend on it.
 */
export function useStatusMessages(): [
  string | null,
  (said: string | News | { over: string } | null) => void,
  readonly StatusMessage[],
] {
  const [current, setCurrent] = useState<string | News | null>(null);
  const [earlier, setEarlier] = useState<readonly StatusMessage[]>([]);
  const say = useCallback((said: string | News | { over: string } | null) => {
    if (said && typeof said === "object" && "over" in said)
      return setCurrent((now) => (textOf(now) === said.over ? null : now));
    setCurrent(said);
    const text = textOf(said);
    if (text !== null) setEarlier((list) => remember(list, text, Date.now()));
  }, []);
  useEffect(() => {
    if (typeof current !== "object" || !current) return;
    const goes = setTimeout(() => setCurrent(null), NEWS_STANDS);
    return () => clearTimeout(goes);
  }, [current]);
  return [textOf(current), say, earlier];
}

/** A time of day as 14:03:05, in the computer's time zone. */
export function clock(at: number): string {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

/**
 * Whether the list is open, how to open it, and how to open or close it, as a click on the status bar does.
 * OPEN_MESSAGES opens it; Esc, a click outside it or leaving the window closes it.
 */
export function useMessagesList(): [boolean, () => void, () => void] {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((was) => !was), []);
  useEffect(() => {
    window.addEventListener(OPEN_MESSAGES, show);
    return () => window.removeEventListener(OPEN_MESSAGES, show);
  }, [show]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest(".kd-messages, .kd-window-status"))) close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", close);
    };
  }, [open, close]);
  return [open, show, toggle];
}

/** The status bar's earlier messages, newest first with their time, in a popover over the bar's left end. */
export function MessagesList({ messages }: { messages: readonly StatusMessage[] }) {
  return (
    <div className="kd-messages" role="dialog" aria-label="Earlier messages">
      {messages.length === 0 ? (
        <p className="kd-messages-empty">No messages yet. What the status bar says lands here.</p>
      ) : (
        <ol className="kd-messages-rows">
          {messages.map((m, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two messages can share their words and their second.
            <li key={i} className="kd-messages-row">
              <time className="kd-messages-time" dateTime={new Date(m.at).toISOString()}>
                {clock(m.at)}
              </time>
              <span className="kd-messages-text">{m.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
