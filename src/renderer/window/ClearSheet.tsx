// Clear sessions (board SU-clear): the sessions you are done with, in groups you tick, to archive all at once.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { type Clearable, isTicked } from "./clear.js";
import "./clear-sheet.css";

const GROUPS = [
  ["finished", "Finished"],
  ["unused", "Never used"],
  ["idle", "Idle for over a day"],
] as const;

function Group(props: {
  name: string;
  its: readonly Clearable[];
  ticked: (one: Clearable) => boolean;
  onTick: (its: readonly Clearable[], on: boolean) => void;
}) {
  const { name, its, ticked, onTick } = props;
  const on = its.filter(ticked).length;
  if (its.length === 0) return null;
  return (
    <section className="kd-clear-group" aria-label={name}>
      <label className="kd-clear-head">
        <input
          type="checkbox"
          checked={on === its.length}
          ref={(box) => {
            if (box) box.indeterminate = on > 0 && on < its.length;
          }}
          onChange={(e) => onTick(its, e.target.checked)}
        />
        <span className="kd-sidebar-caps">{name}</span>
        <span className="kd-clear-said">{its.length}</span>
      </label>
      {its.map((one) => (
        <label key={one.session.id}>
          <input type="checkbox" checked={ticked(one)} onChange={(e) => onTick([one], e.target.checked)} />
          <StatusRing state={one.session.ring} size={14} />
          <span className="kd-clear-name">{one.session.name}</span>
          <span className="kd-clear-said">{one.said}</span>
        </label>
      ))}
    </section>
  );
}

/** Mounted while open. The list goes on with the sessions, so one that starts to work meanwhile leaves it. */
export function ClearSheet(props: {
  /** The session whose own ones these are; null for all there are. */
  under: string | null;
  list: readonly Clearable[];
  onArchive: (sessions: readonly Clearable[]) => void;
  onClose: () => void;
}) {
  const { under, list, onArchive, onClose } = props;
  const chips = useKeys();
  // Only what you changed, by session: one that comes to the list while it is open starts as the others did.
  const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(new Map());
  const ticked = (one: Clearable) => changed.get(one.session.id) ?? isTicked(one);
  const onTick = (its: readonly Clearable[], on: boolean) =>
    setChanged(new Map([...changed, ...its.map((one) => [one.session.id, on] as const)]));
  const picked = list.filter(ticked);
  const archive = () => {
    onClose();
    onArchive(picked);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The window behind it has keys of its own, and the ↵ that opened it may still be held.
    e.stopPropagation();
    if (e.key !== "Enter" || e.repeat || picked.length === 0 || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    archive();
  };
  const title = under === null ? "Clear sessions" : `Clear sessions under ${under}`;
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-clear"
        aria-label={title}
        initialFocus=".kd-clear .kd-sheet-body"
        onKeyDown={onKeyDown}
      >
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="secondary" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" tabIndex={-1}>
          {GROUPS.map(([why, name]) => (
            <Group key={why} name={name} its={list.filter((one) => one.why === why)} {...{ ticked, onTick }} />
          ))}
          {list.length === 0 && <p className="kd-sheet-note">Nothing to clear now.</p>}
          <p className="kd-sheet-note">
            They go to History ({chips("window.history")}), where you can reopen them. One that works, needs you, is
            pinned or has unsent changes is never listed.
          </p>
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="primary" kbd="↵" disabled={picked.length === 0} onClick={archive}>
            Archive {picked.length}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
