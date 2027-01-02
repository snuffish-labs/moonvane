// The panel at the Library's right (boards LB-library-list and LB-library-pictures): the picked template whole, what
// you can do with it, and whether Claude is told of it.

import type { ProviderId } from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useId } from "react";
import type { ShelfRef } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { modKey } from "../keys.js";
import { providerName } from "../parts/provider-badge.js";
import type { DraftActs } from "./Drafts.js";
import { Drawn } from "./Drawn.js";
import { fileOf, problemText, type Row, usedAgo } from "./shelves.js";

/** A template's source, or why it couldn't be read. */
export type Source = { source: string } | { error: string };

/** A shelf a template can move to, by the name its tab has. */
export type Target = { name: string; to: ShelfRef };

/** What the panel's controls and a row's menu do to a template. */
export type TemplateActs = {
  /** Goes to New session with the template on its message; null for a file with a mistake, which starts no surface. */
  inNew: (() => void) | null;
  /** Asks for its surface in the session the window showed last; null while none runs, or for a file with a mistake. */
  inLast: { name: string; use: () => void } | null;
  /** Opens the template in the view for making one, as a draft that is saved in its place. */
  edit: () => void;
  rename: () => void;
  duplicate: () => void;
  move: (to: ShelfRef) => void;
  remove: () => void;
  tell: (told: boolean) => void;
};

const keyOf = ({ to }: Target) => (to.shelf === "own" ? "own" : to.folder);

/** Moves the template to the other shelf; with more than one project to move to, a menu of them. */
function MoveButton({ targets, onMove }: { targets: readonly Target[]; onMove: (to: ShelfRef) => void }) {
  const [only] = targets;
  if (!only) return null;
  if (targets.length === 1)
    return (
      <Button variant="quiet" onClick={() => onMove(only.to)}>
        Move to {only.name}
      </Button>
    );
  return (
    <Menu>
      <MenuTrigger className="kd-button" data-variant="quiet">
        Move to…
      </MenuTrigger>
      <MenuContent className="kd-ctx" aria-label="Move to" sideOffset={4}>
        {targets.map((t) => (
          <MenuItem key={keyOf(t)} className="kd-ctx-item" value={keyOf(t)} onSelect={() => onMove(t.to)}>
            <span className="kd-ctx-label">{t.name}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function TemplatePanel(props: {
  row: Row;
  /** Its source; undefined while it is read. */
  source: Source | undefined;
  now: number;
  mac: boolean;
  targets: readonly Target[];
  act: TemplateActs;
  /** What can be done to the change to it that waits in Drafts; null while none does. */
  waits: DraftActs | null;
  provider?: ProviderId | undefined;
  onSettings: () => void;
}) {
  const { row, source, now, mac, targets, act, waits, provider, onSettings } = props;
  const { name, when, told, used, problem } = row.template;
  const chips = useKeys(mac);
  const toldId = useId();
  const who = providerName(provider);
  return (
    <aside className="kd-library-panel" aria-label="Template">
      <h2 className="kd-library-panel-title">{name}</h2>
      <p className="kd-library-panel-meta">
        {fileOf(row.at)} · {usedAgo(used, now)}
      </p>
      <div className="kd-library-acts">
        <div className="kd-library-actions">
          <Button variant="primary" kbd="↵" disabled={!act.inNew} onClick={() => act.inNew?.()}>
            Use in a new session
          </Button>
          {act.inLast && (
            <Button variant="secondary" kbd={modKey(mac, "↵")} onClick={act.inLast.use}>
              <span className="kd-library-use-in">Use in “{act.inLast.name}”</span>
            </Button>
          )}
          <Button variant="quiet" kbd={chips("library.edit")} onClick={act.edit}>
            Edit
          </Button>
        </div>
        <div className="kd-library-actions">
          <Button variant="quiet" onClick={act.duplicate}>
            Duplicate
          </Button>
          <MoveButton targets={targets} onMove={act.move} />
          <span className="kd-library-actions-gap" />
          <Button variant="quiet" kbd={chips("library.delete")} onClick={act.remove}>
            Delete
          </Button>
        </div>
      </div>
      {waits && (
        <section className="kd-library-waits" aria-label="A change to it">
          <p>A change to it waits in Drafts</p>
          <Button variant="quiet" onClick={waits.remove}>
            Discard
          </Button>
          <Button variant="secondary" kbd={chips("library.save")} disabled={!waits.save} onClick={() => waits.save?.()}>
            Save it
          </Button>
        </section>
      )}
      <div className="kd-library-told">
        <button
          type="button"
          role="switch"
          className="kd-switch"
          aria-labelledby={toldId}
          aria-checked={told}
          onClick={() => act.tell(!told)}
        />
        <span id={toldId}>{who} is told of it in new sessions</span>
        <span className="kd-library-actions-gap" />
        <Button variant="quiet" kbd={chips("window.settings")} onClick={onSettings}>
          Rules in Settings
        </Button>
      </div>
      {problem && (
        <p className="kd-library-error" role="alert">
          This file has a mistake, so no surface can start from it. {problemText(problem)}
        </p>
      )}
      <h3 className="kd-library-panel-head">When to use it</h3>
      <p className="kd-library-panel-text">{when ?? `Its file doesn't say, so ${who} goes by its name.`}</p>
      {!problem && (
        <>
          <h3 className="kd-library-panel-head">How it looks, with example numbers</h3>
          {source === undefined && <p className="kd-library-note">Reading the template…</p>}
          {source && "error" in source && (
            <p className="kd-library-error" role="alert">
              {source.error}
            </p>
          )}
          {source && "source" in source && <Drawn source={source.source} macros={row.macros} />}
        </>
      )}
    </aside>
  );
}
