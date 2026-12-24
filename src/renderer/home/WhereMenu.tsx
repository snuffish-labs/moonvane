// Where home's message goes (board CO-new): a session in the folder, its coordinator, or the phases of a plan. Run as
// phases turns the menu into the folder's plans with a phase left to do, and any other plan file (board PN-menu).

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";
import { folderName, shortPath } from "../window/sessions.js";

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

export function WhereMenu(props: {
  folder: string | null;
  disabled: boolean;
  coordinate: boolean;
  /** The folder of the repository's coordinator, when it has one. */
  coordinator: string | undefined;
  onCoordinate: (coordinate: boolean) => void;
  /** Home's message box has text, which the new plan starts from. */
  written: boolean;
  read: (cwd: string) => Promise<OpenPlan[]>;
  onError: (message: string) => void;
  /** Runs the next phase of a plan, or of one the user picks when `file` is null. */
  onRun: (file: string | null) => void;
  /** Opens the New plan sheet. */
  onNew: () => void;
}) {
  const { folder, coordinate, coordinator, onCoordinate, read, onError, onRun, onNew } = props;
  const [shown, setShown] = useState<"where" | OpenPlan[] | null>(null);
  // A pick goes on to the message or the sheet, so the closing menu leaves the focus alone; Esc goes back to the button.
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu ends at Send's edge, not this button's, so it stays over the message box.
  const [row, setRow] = useState<Element | null>(null);
  const plans = Array.isArray(shown) ? shown : null;
  const menu = useRef<HTMLDivElement>(null);
  // The plans take the place of the row that had the focus, and the menu's keys need it.
  useEffect(() => {
    if (plans) menu.current?.focus();
  }, [plans]);
  const reading = useRef(0);
  const show = (next: typeof shown) => {
    // Plans still being read are for a menu that has changed since.
    reading.current += 1;
    setShown(next);
  };
  const open = () => {
    setWent(false);
    setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    show("where");
  };
  const pick = (to: boolean) => {
    setWent(true);
    show(null);
    onCoordinate(to);
  };
  const phases = () => {
    if (folder === null) return;
    const mine = ++reading.current;
    read(folder).then(
      (found) => mine === reading.current && show(found),
      (err: unknown) => {
        if (mine !== reading.current) return;
        show(null);
        onError(`Couldn't read the folder's plans: ${err instanceof Error ? err.message : String(err)}`);
      },
    );
  };
  const run = (file: string | null) => {
    show(null);
    onRun(file);
  };
  const startNew = () => {
    setWent(true);
    show(null);
    onNew();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const at = plans?.slice(0, KEYED)[Number(key) - 1];
    const keys: Record<string, () => void> = plans
      ? { n: startNew, o: () => run(null) }
      : { "1": () => pick(false), "2": () => pick(true), p: phases };
    const act = at ? () => run(at.file) : keys[key];
    if (!act) return;
    e.preventDefault();
    act();
  };
  const goes = coordinator
    ? `${folderName(coordinator)} already has a coordinator. Your message goes to it.`
    : "Your message goes to a coordinator for this folder, and it answers with a proposal.";
  const label = coordinate ? "Coordinate" : "This folder";
  return (
    <Menu open={shown !== null} onOpenChange={(next) => (next ? open() : show(null))}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        data-on={coordinate || undefined}
        disabled={folder === null || props.disabled}
        aria-label={`Where it runs: ${label}`}
        title={coordinate ? goes : "Your message starts a session in this folder."}
      >
        <span>{label}</span>
        <span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        ref={menu}
        className="kd-ctx kd-home-folders"
        aria-label={plans ? "Run as phases" : "Where it runs"}
        anchor={row}
        align="end"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {plans ? (
          <PlanItems plans={plans} written={props.written} onRun={run} onNew={startNew} />
        ) : (
          <WayItems {...{ folder, coordinate, coordinator, goes }} onPick={pick} onPhases={phases} />
        )}
      </MenuContent>
    </Menu>
  );
}

function WayItems(props: {
  folder: string | null;
  coordinate: boolean;
  coordinator: string | undefined;
  /** What Coordinate does here, in a sentence. */
  goes: string;
  onPick: (coordinate: boolean) => void;
  onPhases: () => void;
}) {
  const { folder, coordinate, coordinator, goes, onPick, onPhases } = props;
  return (
    <>
      <MenuItem
        className="kd-ctx-item"
        value="folder"
        label="This folder"
        aria-current={!coordinate || undefined}
        onSelect={() => onPick(false)}
      >
        <Way name="This folder" says={`a session in ${shortPath(folder ?? "")}`} />
        <Kbd keys="1" />
      </MenuItem>
      <MenuItem
        className="kd-ctx-item"
        value="coordinate"
        label="Coordinate"
        title={goes}
        aria-current={coordinate || undefined}
        onSelect={() => onPick(true)}
      >
        <Way
          name="Coordinate"
          says={coordinator ? "goes to the coordinator it has" : "a coordinator splits up the work"}
        />
        <Kbd keys="2" />
      </MenuItem>
      <MenuSeparator className="kd-ctx-rule" />
      <MenuItem className="kd-ctx-item" value="phases" label="Run as phases" closeOnSelect={false} onSelect={onPhases}>
        <Way name="Run as phases…" says="one session per phase of a plan" />
        <Kbd keys="P" />
      </MenuItem>
    </>
  );
}

function PlanItems(props: {
  plans: OpenPlan[];
  written: boolean;
  onRun: (file: string | null) => void;
  onNew: () => void;
}) {
  const { plans, written, onRun, onNew } = props;
  return (
    <>
      {plans.map((plan, i) => (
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
      {plans.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
      <MenuItem className="kd-ctx-item" value="new" onSelect={onNew}>
        <span>{written ? "New plan from what you wrote…" : "New plan…"}</span>
        <Kbd keys="N" />
      </MenuItem>
      <MenuItem className="kd-ctx-item" value="choose" onSelect={() => onRun(null)}>
        <span>Choose a plan file…</span>
        <Kbd keys="O" />
      </MenuItem>
    </>
  );
}

function Way({ name, says }: { name: string; says: string }) {
  return (
    <>
      <span className="kd-home-folder-name">{name}</span>
      <span className="kd-home-folder-path">{says}</span>
      <span className="kd-home-gap" />
    </>
  );
}
