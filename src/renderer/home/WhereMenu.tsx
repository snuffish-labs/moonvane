// Where home's message goes (boards CO-new, WT-off, CL-new and SV-run): a session in the folder, its coordinator, a
// session in a new worktree, one on your own server, a cloud session on claude.ai, or the phases of a plan. Run as
// phases turns the menu into the folder's plans with a phase left to do, and any other plan file (board PN-menu).

import { Menu, MenuContent, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, Suspense, useLayoutEffect, useRef, useState } from "react";
import type { CloudStart } from "../../main/cloud/cloud-start.js";
import type { OpenPlan } from "../../main/plans/plans.js";
import { errorText } from "../error-text.js";
import { lazyView } from "../lazy-view.js";
import { folderName } from "../window/sessions.js";
import { KEYED_PLANS } from "./choices.js";
import type { ServerStart } from "./server-start.js";

/** Where a first message goes: a session in the folder, the folder's coordinator, or a session in a new worktree. */
export type Where = "folder" | "coordinate" | "worktree";

/** Where it runs: on this computer as `Where` says, on your own server (plan SV6), or on claude.ai (decision 1546). */
export type Place = Where | "server" | "cloud";

const LABELS: Record<Exclude<Place, "server">, string> = {
  folder: "This folder",
  coordinate: "Coordinate",
  worktree: "New worktree",
  cloud: "Run in cloud",
};

const CLOUD_DOES = "claude.ai runs the session, so it goes on with this computer closed.";

// The window opens on home, so what the menu shows isn't in its first scripts.
const WhereItems = lazyView(async () => (await import("./WhereItems.js")).WhereItems);

export function WhereMenu(props: {
  folder: string | null;
  disabled: boolean;
  where: Place;
  /** The folder of the repository's coordinator, when it has one. */
  coordinator: string | undefined;
  /** Why the folder can't have a new worktree; undefined when it can, and until that is read. */
  noWorktree: string | undefined;
  /** Whether a cloud session can start from the folder, and why not; undefined until that is read. */
  start: CloudStart | undefined;
  /** Whether a session on your server can start from the folder, and why not; undefined while you have none. */
  there: ServerStart | undefined;
  /** Whether the selected provider supports Run in cloud (claude.ai). */
  cloudSupported?: boolean;
  mac: boolean;
  onWhere: (where: Place) => void;
  /** Home's message box has text, which the new plan starts from. */
  written: boolean;
  read: (cwd: string) => Promise<OpenPlan[]>;
  onError: (message: string) => void;
  /** Runs the next phase of a plan, or of one the user picks when `file` is null. */
  onRun: (file: string | null) => void;
  /** Opens the New plan sheet. */
  onNew: () => void;
}) {
  const {
    folder,
    where,
    coordinator,
    noWorktree,
    start,
    there,
    cloudSupported = true,
    onWhere,
    read,
    onError,
    onRun,
    onNew,
  } = props;
  const [shown, setShown] = useState<"where" | OpenPlan[] | null>(null);
  // A pick goes on to the message or the sheet, so the closing menu leaves the focus alone; Esc goes back to the button.
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu ends at Send's edge, not this button's, so it stays over the message box.
  const [row, setRow] = useState<Element | null>(null);
  const plans = Array.isArray(shown) ? shown : null;
  const menu = useRef<HTMLDivElement>(null);
  // The plans take the place of the row that had the focus, and the menu's keys need it.
  // Before the paint, so no key falls between the two.
  useLayoutEffect(() => {
    if (plans) menu.current?.focus();
  }, [plans]);
  const reading = useRef(0);
  // The last key pressed while the plans are read, which is for the menu they come in. Null when nothing is read.
  const early = useRef<{ key: string } | null>(null);
  const show = (next: typeof shown) => {
    // Plans still being read are for a menu that has changed since.
    reading.current += 1;
    early.current = null;
    setShown(next);
  };
  const open = () => {
    setWent(false);
    setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    show("where");
  };
  const pick = (to: Place) => {
    setWent(true);
    show(null);
    onWhere(to);
  };
  const phases = () => {
    if (folder === null) return;
    const mine = ++reading.current;
    early.current = { key: "" };
    read(folder).then(
      (found) => {
        if (mine !== reading.current) return;
        const pressed = early.current?.key ?? "";
        show(found);
        actOf(pressed, found)?.();
      },
      (err: unknown) => {
        if (mine !== reading.current) return;
        show(null);
        onError(`Couldn't read the folder's plans: ${errorText(err)}`);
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
  /** What a key does in the menu: the folder's plans, or with null where the message goes. */
  const actOf = (key: string, plans: OpenPlan[] | null): (() => void) | undefined => {
    const at = plans?.slice(0, KEYED_PLANS)[Number(key) - 1];
    if (at) return () => run(at.file);
    const keys: Record<string, () => void> = plans
      ? { n: startNew, o: () => run(null) }
      : {
          "1": () => pick("folder"),
          "2": () => pick("coordinate"),
          ...(noWorktree === undefined && { "3": () => pick("worktree") }),
          ...(there && !("refused" in there) && { "4": () => pick("server") }),
          // Your server has the 4 once you have one (the pick of 2026-12-31).
          ...(cloudSupported && !(start && "refused" in start) && { [there ? "5" : "4"]: () => pick("cloud") }),
          p: phases,
        };
    return keys[key];
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (early.current && /^[a-z1-9]$/.test(key)) {
      early.current.key = key;
      e.preventDefault();
      return;
    }
    const act = actOf(key, plans);
    if (!act) return;
    e.preventDefault();
    act();
  };
  const coordinates = coordinator
    ? `${folderName(coordinator)} already has a coordinator. Your message goes to it.`
    : "Your message goes to a coordinator for this folder, and it answers with a proposal.";
  const serverDoes = `${there?.name ?? "Your server"} runs the session, so it goes on with this ${props.mac ? "Mac" : "computer"} closed.`;
  const label = where === "server" ? `Run on ${there?.name ?? "your server"}` : LABELS[where];
  const titles: Record<Place, string> = {
    folder: "Your message starts a session in this folder.",
    coordinate: coordinates,
    worktree: "Your message starts a session in a new worktree, on a branch of its own.",
    server: serverDoes,
    cloud: CLOUD_DOES,
  };
  return (
    <Menu open={shown !== null} onOpenChange={(next) => (next ? open() : show(null))}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        data-on={where !== "folder" || undefined}
        disabled={folder === null || props.disabled}
        aria-label={`Where it runs: ${label}`}
        title={titles[where]}
        // The button has the focus until the open menu takes it.
        onKeyDown={shown === null ? undefined : onKeyDown}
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
        <Suspense fallback={null}>
          <WhereItems
            {...{ folder, where, coordinator, coordinates, noWorktree, plans, written: props.written, cloudSupported }}
            cloud={CLOUD_DOES}
            start={start}
            there={there}
            mac={props.mac}
            serverDoes={serverDoes}
            onPick={pick}
            onPhases={phases}
            onRun={run}
            onNew={startNew}
          />
        </Suspense>
      </MenuContent>
    </Menu>
  );
}
