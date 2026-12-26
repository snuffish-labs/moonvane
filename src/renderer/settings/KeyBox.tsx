// A shortcut's key in a box that changes it (boards KB-keys, KB-listening and KB-taken), for Settings › Keyboard's rows
// and Vim's.

import { type FocusEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import type { SettingsBridge } from "../../shared/ipc.js";
import { type KeyMap, keyOf, keyText, systemText } from "../../shared/key-map.js";
import { type Holder, holderOf } from "../../shared/shortcut-list.js";
import { pauseKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";

export type KeyChanges = {
  keys: KeyMap;
  mac: boolean;
  bridge: Pick<SettingsBridge, "bindKey" | "listenForKey">;
  /** Shows why `work` failed over the page. */
  shownError: (work: Promise<void>) => void;
  /** Goes to a shortcut's row in Settings › Keyboard. */
  onShow: (row: Holder) => void;
};

/** Whether the focus goes out of the row, and not to something else in it. */
export const leaves = (e: FocusEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget);

/** Why a row can't have a key: another shortcut has it, or main's words. */
type Refused = { key: string } & ({ holder: Holder } | { why: string });

/** What a row of a shortcut draws: `row` goes on its element, `note` under its name and `box` at its end. */
export type KeyBox = {
  row: {
    "data-waiting": true | undefined;
    onBlur: (e: FocusEvent<HTMLElement>) => void;
    onKeyDown: (e: KeyboardEvent) => void;
  };
  note: ReactNode;
  box: ReactNode;
  focus: () => void;
};

/**
 * The box of the shortcut `id`, which its row calls `name`. Pressed, it waits, and the next key becomes the shortcut's.
 * One that can't is refused, naming what has it, and the row waits on for another. Esc or going elsewhere keeps the key.
 */
export function useKeyBox(id: ShortcutId, name: string, changes: KeyChanges): KeyBox {
  const { keys, mac, bridge, shownError, onShow } = changes;
  const [waiting, setWaiting] = useState(false);
  const [refused, setRefused] = useState<Refused | null>(null);
  const own = useRef<HTMLButtonElement>(null);
  const focus = () => own.current?.focus();
  const noteId = useId();
  const [key, first] = [keyText(keys[id], mac), keyText(DEFAULT_KEYS[id], mac)];
  const isChanged = keys[id] !== DEFAULT_KEYS[id];
  const waitsFor = refused ? keyText(refused.key, mac) : "Press the new key";
  const text = waiting ? waitsFor : key;

  useEffect(() => {
    if (!waiting) return;
    // A hint presses the box without giving it the focus.
    own.current?.focus();
    pauseKeys(true);
    shownError(bridge.listenForKey(true));
    return () => {
      pauseKeys(false);
      shownError(bridge.listenForKey(false));
    };
  }, [waiting, bridge, shownError]);

  const stop = () => {
    setWaiting(false);
    setRefused(null);
  };
  /** Gives the shortcut `asked`, or its own key back with null. */
  const ask = (asked: string | null) => {
    const next = asked ?? DEFAULT_KEYS[id];
    if (next === keys[id]) return stop();
    const holder = holderOf(id, next, keys);
    if (holder) return setRefused({ key: next, holder });
    bridge.bindKey(id, asked).then(stop, (err: unknown) => setRefused({ key: next, why: errorText(err) }));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Tab goes on to what is next, which ends the wait.
    if (!waiting || e.key === "Tab") return;
    // On the link to what has the key, these press it.
    if (e.target !== own.current && (e.key === "Enter" || e.key === " ")) return;
    e.preventDefault();
    e.stopPropagation();
    // The link goes with the refusal.
    focus();
    // The ↵ that opened the box may still be down.
    if (e.repeat) return;
    if (e.key === "Escape") return stop();
    const pressed = keyOf(e.nativeEvent, mac);
    if (pressed) ask(pressed);
  };

  return {
    focus,
    row: {
      "data-waiting": waiting || undefined,
      onBlur: (e) => {
        if (leaves(e)) stop();
      },
      onKeyDown,
    },
    note: refused ? (
      <WhyNot
        id={noteId}
        refused={refused}
        keeps={waiting ? key : null}
        mac={mac}
        onShow={(holder) => {
          stop();
          onShow(holder);
        }}
      />
    ) : (
      waiting && (
        <span className="kd-key-note" id={noteId}>
          Esc keeps {key}
        </span>
      )
    ),
    box: (
      <span className="kd-key-end">
        {isChanged && !waiting && (
          <>
            <span className="kd-key-why">was {first}</span>
            <button
              type="button"
              className="kd-key-link"
              aria-label={`Reset ${name} to ${first}`}
              onClick={() => {
                // This link goes with the change.
                focus();
                ask(null);
              }}
            >
              Reset
            </button>
          </>
        )}
        <button
          type="button"
          ref={own}
          className="kd-key"
          data-state={waiting ? (refused ? "refused" : "waiting") : isChanged ? "changed" : undefined}
          aria-label={`${name}: ${text}`}
          aria-describedby={waiting || refused ? noteId : undefined}
          onClick={() => {
            setRefused(null);
            setWaiting((was) => !was);
          }}
        >
          {text}
        </button>
      </span>
    ),
  };
}

/** Why a row can't have a key, with a link to the row that has it. `keeps`: the key it has while it waits for another. */
function WhyNot({
  id,
  refused,
  keeps,
  mac,
  onShow,
}: {
  id: string;
  refused: Refused;
  keeps: string | null;
  mac: boolean;
  onShow: (row: Holder) => void;
}) {
  if ("why" in refused)
    return (
      <span className="kd-key-note kd-key-refused" id={id} role="alert">
        ✗ {refused.why}.{keeps && ` Esc keeps ${keeps}.`}
      </span>
    );
  const { key, holder } = refused;
  return (
    <span className="kd-key-note kd-key-refused" id={id} role="alert">
      ✗ {keyText(key, mac)} is taken:{" "}
      <button type="button" className="kd-key-link" onClick={() => onShow(holder)}>
        {systemText(holder.name, mac)}
      </button>
      , in {holder.tab}. {keeps ? `Press another key, or Esc to keep ${keeps}.` : "Give that one another key first."}
    </span>
  );
}
