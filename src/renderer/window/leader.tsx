// The Space leader (plan M2 K3, decision 0016, board *Space leader* on canvas page J): Space in normal mode opens a
// which-key panel at the foot of the view with the keys that can follow, and the next key acts and closes it.
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { keyLabel, type LeaderGroup, pressed, typing } from "../keys.js";
import { sheetOver } from "./focus.js";

/**
 * The leader key (Space, unless the key map says otherwise) with no modifier in normal mode, with no sheet open, and
 * not on a checkbox, radio or switch, which Space toggles. An open sheet keeps the key even when focus has slipped out
 * of it onto the page. Shift stays allowed for a key the layout types with it.
 */
function opensLeader(e: KeyboardEvent, main: HTMLElement | null, on: boolean, leader: string): boolean {
  if (!on || !pressed(e, leader) || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  if (leader === "Space" && e.shiftKey) return false;
  if (main && sheetOver(main)) return false;
  if (!(e.target instanceof Element)) return true;
  return (
    e.target.closest('[role="dialog"]') === null &&
    !e.target.matches('input, [role="switch"], [role="checkbox"], [role="radio"]')
  );
}

/** Keys that only modify the next one: Shift on the way to ? leaves the panel open. */
const MODIFIERS = ["Shift", "Meta", "Control", "Alt"];

/**
 * The key after Space as the panel's rows name it: a letter in lower case, as Caps Lock gives N for n. Undefined for
 * a modifier on its way to a key (Shift for ?), null for a held Space repeating, which is neither.
 */
function nextKey(e: KeyboardEvent, leader: string): string | null | undefined {
  if (MODIFIERS.includes(e.key)) return undefined;
  if (e.repeat && pressed(e, leader)) return null;
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

/** Where the leader is: closed, waiting for its key with the panel not shown yet, or showing the panel. */
type LeaderState = "closed" | "waiting" | "open";

/**
 * Space starts the leader. Its panel shows after `pause` ms (Settings › Vim's Show what comes next after; 0 at once),
 * and a key typed before then acts all the same. While the leader waits, the next key is its alone: it is taken ahead
 * of every other listener (the view's own single keys among them), acts, and closes the panel. Esc, another key, a
 * click outside or leaving the window only close it. `main` is the window's main region, to tell a sheet over it from
 * its own overlays. `on` is Settings › Vim's Vim keys: off, Space opens nothing. `leader` is the key map's leader key. Returns whether the leader waits for
 * a key, whether its panel shows, and how to close it.
 */
export function useLeader(
  main: RefObject<HTMLElement | null>,
  act: (key: string) => void,
  on: boolean,
  pause: number,
  leader: string,
): [boolean, boolean, () => void] {
  const [state, setState] = useState<LeaderState>("closed");
  const close = useCallback(() => setState("closed"), []);
  // The latest act, so the listeners don't come and go with each render.
  const acts = useRef(act);
  acts.current = act;
  useEffect(() => {
    if (state !== "waiting") return;
    const show = setTimeout(() => setState("open"), pause);
    return () => clearTimeout(show);
  }, [state, pause]);
  useEffect(() => {
    const active = state !== "closed";
    const start: LeaderState = pause > 0 ? "waiting" : "open";
    const onKey = (e: KeyboardEvent) => {
      const key = active || opensLeader(e, main.current, on, leader) ? nextKey(e, leader) : undefined;
      if (key === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      if (!active) return setState(start);
      if (key === null) return;
      close();
      acts.current(key);
    };
    const onDown = (e: PointerEvent) => {
      if (active && !(e.target instanceof Element && e.target.closest(".kd-leader"))) close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    // Back from another app, the first key would otherwise go to a panel left open behind it.
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", close);
    };
  }, [state, close, main, on, pause, leader]);
  return [state !== "closed", state === "open", close];
}

/** The which-key panel across the foot of the view, over its last rows. */
export function LeaderPanel(props: { leader: string; groups: readonly LeaderGroup[]; onClose: () => void }) {
  const { leader, groups, onClose } = props;
  return (
    <div className="kd-leader" role="dialog" aria-label={`${keyLabel(leader)}: what comes next`}>
      <div className="kd-leader-head">
        <span className="kd-leader-space">
          <Kbd keys={keyLabel(leader)} />
        </span>
        <span aria-hidden="true">›</span>
        <span className="kd-leader-title">What next?</span>
        <span className="kd-leader-hint">A key below, or</span>
        <button type="button" className="kd-kbd kd-leader-esc" onClick={onClose}>
          esc
        </button>
      </div>
      <div className="kd-leader-groups">
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h2 className="kd-leader-caps">{g.title}</h2>
            <ul className="kd-leader-rows">
              {g.rows.map((r) => (
                <li key={r.key} className="kd-leader-row" aria-disabled={r.off || undefined}>
                  <span className="kd-leader-key">{r.key}</span>
                  <span className="kd-leader-name">{r.name}</span>
                  {r.also && <Kbd keys={r.also} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
