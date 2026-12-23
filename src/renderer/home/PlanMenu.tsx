// Run as phases on home (board PN-menu): the folder's plans with a phase left to do, and any other plan file.

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";

/** Plans that get a number key. */
export const KEYED = 4;

/** A plan's row, `at` its place in the list: what it is called, the phase that comes next, and its number key. */
export function PlanWords({ plan, at }: { plan: OpenPlan; at: number }) {
  return (
    <>
      <PlanIcon />
      <span className="kd-home-folder-name">{plan.name}</span>
      <span className="kd-home-folder-path">
        phase {plan.next.number} of {plan.phases} · {plan.next.name}
      </span>
      <span className="kd-home-gap" />
      {at < KEYED ? <Kbd keys={String(at + 1)} /> : <span className="kd-home-unkeyed" />}
    </>
  );
}

export function PlanMenu(props: {
  folder: string | null;
  disabled: boolean;
  /** Home's message box has text, which the new plan starts from. */
  written: boolean;
  read: (cwd: string) => Promise<OpenPlan[]>;
  onError: (message: string) => void;
  /** Runs the next phase of a plan, or of one the user picks when `file` is null. */
  onRun: (file: string | null) => void;
  /** Opens the New plan sheet. */
  onNew: () => void;
}) {
  const { folder, read, onError, onRun, onNew } = props;
  const [plans, setPlans] = useState<OpenPlan[] | null>(null);
  // The sheet takes the focus, so the closing menu leaves it alone.
  const [toSheet, setToSheet] = useState(false);
  const shown = useRef(folder);
  useEffect(() => {
    shown.current = folder;
    setPlans(null);
  }, [folder]);
  // Read before it opens, so no plan pushes the rows down under the pointer.
  const open = () => {
    if (folder === null) return;
    setToSheet(false);
    read(folder).then(
      (found) => shown.current === folder && setPlans(found),
      (err: unknown) =>
        onError(`Couldn't read the folder's plans: ${err instanceof Error ? err.message : String(err)}`),
    );
  };
  const startNew = () => {
    setToSheet(true);
    onNew();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const at = plans?.slice(0, KEYED)[Number(key) - 1];
    if (!at && key !== "o" && key !== "n") return;
    e.preventDefault();
    setPlans(null);
    if (key === "n") startNew();
    else onRun(at?.file ?? null);
  };
  return (
    <Menu open={plans !== null} onOpenChange={(next) => (next ? open() : setPlans(null))}>
      <MenuTrigger
        className="kd-button"
        data-variant="secondary"
        disabled={folder === null || props.disabled}
        title="Runs a plan one phase per session."
      >
        Run as phases<span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Run as phases"
        align="end"
        sideOffset={4}
        finalFocus={toSheet ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {plans?.map((plan, i) => (
          <MenuItem
            key={plan.file}
            className="kd-ctx-item"
            value={plan.file}
            label={plan.name}
            title={plan.file}
            onSelect={() => onRun(plan.file)}
          >
            <PlanWords plan={plan} at={i} />
          </MenuItem>
        ))}
        {plans && plans.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
        <MenuItem className="kd-ctx-item" value="new" onSelect={startNew}>
          <span>{props.written ? "New plan from what you wrote…" : "New plan…"}</span>
          <Kbd keys="N" />
        </MenuItem>
        <MenuItem className="kd-ctx-item" value="choose" onSelect={() => onRun(null)}>
          <span>Choose a plan file…</span>
          <Kbd keys="O" />
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
