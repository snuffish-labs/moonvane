import { capabilitiesFor } from "@moonvane/core/protocol";
import { type ComponentProps, createContext, useContext } from "react";
import { systemText } from "../../shared/key-map.js";
import type { Group } from "../../shared/workspaces.js";
import { ContextMenu, type MenuAction, type MenuSubmenu } from "../../ui/components/Menu.js";
import type { Clash } from "../../ui/components/SessionRow.js";
import { type Chips, useKeys } from "../bound-keys.js";
import type { Nudge } from "./row-order.js";
import type { SessionEntry } from "./Window.js";

/** What a session's right-click menu and row do to the session with this id, which may not be the one shown. */
export interface RowActions {
  /** A new session in the session's folder, as ⌥⌘N does for the shown one. */
  newIn: (id: string) => void;
  rename: (id: string) => void;
  /** Review, on what changed in the session's folder since you looked at it. */
  diffSince: (id: string) => void;
  /** Review, on the file a line under the row names, in what the session's side changed since the two parted. */
  reviewClash: (id: string, clash: Clash) => void;
  markDone: (id: string) => void;
  handOff: (id: string) => void;
  runPlan: (id: string) => void;
  backToCli: (id: string) => void;
  archive: (id: string) => void;
  /** Clear sessions, for those that stand under the session. */
  clear: (id: string) => void;
  /** Opens claude.ai for a cloud session. */
  openCloud: (id: string) => void;
  /** Brings a cloud session home to a local session. */
  bringHome: (id: string) => void;
  /** Says where the work on the session's `branch` lands: on another, or null when it isn't merged anywhere. */
  landOn: (id: string, branch: string, to: string | null) => void;
  /** Opens every branch that the work on `branch` can land on, to pick from. */
  pickTarget: (id: string, branch: string) => void;
  /** Pins the session's workspace, or takes its pin off. */
  pin: (id: string, on: boolean) => void;
  /** Puts the session's workspace in the group `group` of yours, or in none. */
  putIn: (id: string, group: string | null) => void;
  /** Makes a group with the session's workspace in it. */
  newGroup: (id: string) => void;
}

/** Your groups, and the one a row's workspace is in. */
export interface RowGroups {
  list: readonly Group[];
  its: string | undefined;
}

/** Whether the sessions under a row are folded, whether one of them is shown then, and what folds them. */
export interface Fold {
  folded: boolean;
  holds: boolean;
  onFold: (on: boolean) => void;
}

interface MenuContext {
  chips: Chips;
  mac: boolean;
  /** Settings › Vim's Vim keys: V, S and T place a session only with them on. */
  vimKeys: boolean;
  /** Whether the session's workspace is pinned; absent outside the sidebar, whose rows a pin orders. */
  pinned?: boolean;
  /** Absent outside the sidebar, as `pinned` is. */
  groups?: RowGroups;
  /** Moves the session's workspace; absent where a drag of the row wouldn't. */
  nudge?: Nudge | undefined;
  /** On a row that has sessions under it. */
  fold?: Fold | undefined;
  actions: RowActions;
  /** v, s or t on the session's row: beside, below or as a tab of the shown session's pane. */
  onPlace: (session: string, key: "v" | "s" | "t") => void;
}

/** Lands on (board `LO-menu`), for a session whose branch lands somewhere: the default branch, the likely ones, any other, or none. */
function landsOnMenu({ id, landsOn }: SessionEntry, actions: RowActions): MenuSubmenu[] {
  if (!landsOn) return [];
  const { branch, main, likely, to } = landsOn;
  const choice = (label: string, target: string | null): MenuAction => ({
    label,
    checked: target === to,
    onSelect: () => actions.landOn(id, branch, target),
  });
  return [
    {
      label: "Lands on",
      groups: [
        [
          ...[main, ...likely].map((name) => choice(name, name)),
          { label: "Another branch…", onSelect: () => actions.pickTarget(id, branch) },
        ],
        [choice("It isn’t merged anywhere", null)],
      ],
    },
  ];
}

/** Move to group (board `GP-menu`): each of yours, a new one, and out of the one it is in. */
function groupMenu(id: string, { list, its }: RowGroups, actions: RowActions): MenuSubmenu {
  const yours = list.map(({ id: group, name }): MenuAction => {
    return { id: group, label: name, checked: group === its, onSelect: () => actions.putIn(id, group) };
  });
  const out: MenuAction = { label: "Take out of its group", onSelect: () => actions.putIn(id, null) };
  const others = [{ label: "New group…", onSelect: () => actions.newGroup(id) }, ...(its === undefined ? [] : [out])];
  return { label: "Move to group", groups: yours.length > 0 ? [yours, others] : [others] };
}

/** Folds the sessions under a row or shows them: in its menu, and on its row's arrow. */
export const foldAction = ({ folded, onFold }: Fold): MenuAction => ({
  label: folded ? "Show its sessions" : "Fold its sessions",
  keys: folded ? "→" : "←",
  onSelect: () => onFold(!folded),
});

/** What ends session `s`: one on your own server is no longer listed anywhere here once it ends. */
const endsAs = ({ server }: SessionEntry) => (server === undefined ? "Archive" : `Stop on ${server}`);

/** What a cloud session's row has. */
const cloudMenu = (s: SessionEntry, { chips, actions }: MenuContext): MenuAction[][] => [
  [
    { label: "Open on claude.ai", onSelect: () => actions.openCloud(s.id) },
    ...(s.bringsHome ? [{ label: "Bring home", onSelect: () => actions.bringHome(s.id) }] : []),
  ],
  [
    {
      label: "Remove the row",
      keys: chips("session.archive"),
      destructive: true,
      onSelect: () => actions.archive(s.id),
    },
  ],
];

const homeOf = (s: SessionEntry, { actions }: MenuContext): MenuAction[][] =>
  s.brings === undefined ? [] : [[{ label: "Bring home", onSelect: () => actions.bringHome(s.id) }]];

/** The groups of board B1 for one session: start, the session's own actions, place, archive. */
export function sessionMenu(s: SessionEntry, c: MenuContext): (MenuAction | MenuSubmenu)[][] {
  const { chips, vimKeys, actions } = c;
  if (s.cloud) return cloudMenu(s, c);
  const place = (label: string, key: "v" | "s" | "t"): MenuAction => ({
    label,
    ...(vimKeys ? { keys: key.toUpperCase() } : {}),
    onSelect: () => c.onPlace(s.id, key),
  });
  const done: MenuAction = {
    label: s.done ? "Mark not done" : "Mark done",
    keys: chips("session.done"),
    disabled: s.queued === true,
    onSelect: () => actions.markDone(s.id),
  };
  const { pinned, groups } = c;
  const pin: MenuAction[] =
    pinned === undefined
      ? []
      : [{ label: pinned ? "Unpin workspace" : "Pin workspace", onSelect: () => actions.pin(s.id, !pinned) }];
  const { nudge, fold } = c;
  const move = (label: string, keys: string, onSelect: (() => void) | null): MenuAction => ({
    label,
    keys: systemText(keys, c.mac),
    disabled: onSelect === null,
    onSelect: () => onSelect?.(),
  });
  const moves = nudge ? [move("Move up", "⌥↑", nudge.up), move("Move down", "⌥↓", nudge.down)] : [];
  const end: (MenuAction | MenuSubmenu)[][] = [
    [
      ...landsOnMenu(s, actions),
      {
        label: "Place in this workspace",
        groups: [[place("Beside", "v"), place("Below", "s"), place("As a tab", "t")]],
      },
      ...(groups ? [groupMenu(s.id, groups, actions)] : []),
      ...(fold ? [foldAction(fold)] : []),
      ...(s.leads ? [{ label: "Clear sessions…", onSelect: () => actions.clear(s.id) }] : []),
      ...pin,
      ...moves,
    ],
    [{ label: endsAs(s), keys: chips("session.archive"), destructive: true, onSelect: () => actions.archive(s.id) }],
  ];
  // Its folder is on another computer, which also keeps its name and its past.
  if (s.server !== undefined) return [...homeOf(s, c), ...end];
  // A review can't be renamed, and the rest would open a teammate's code in a session that writes.
  if (s.pull) return [[done], ...end];
  return [
    [{ label: "New session in this folder", keys: chips("window.sessionHere"), onSelect: () => actions.newIn(s.id) }],
    [
      { label: "Rename", keys: chips("session.rename"), onSelect: () => actions.rename(s.id) },
      done,
      {
        label: "Hand off…",
        keys: chips("session.handoff"),
        disabled: s.starting === true || s.coordinator === true || s.queued === true,
        onSelect: () => actions.handOff(s.id),
      },
      {
        label: "Run as phases…",
        disabled: s.readOnly === true || s.coordinator === true || s.queued === true,
        onSelect: () => actions.runPlan(s.id),
      },
      ...backToCliItem(s, chips, actions),
    ],
    ...end,
  ];
}

function backToCliItem(s: SessionEntry, chips: Chips, actions: RowActions): MenuAction[] {
  if (!capabilitiesFor(s.provider ?? "claude").backToCli) return [];
  return [
    {
      label: "Back to CLI",
      keys: chips("session.terminal"),
      disabled: s.stopped === true || s.coordinator === true,
      onSelect: () => actions.backToCli(s.id),
    },
  ];
}

/** The area a session's right-click menu opens on, headed by the session's ring, name and folder. */
export function RowMenu({
  session,
  mac,
  vimKeys,
  pinned,
  groups,
  nudge,
  fold,
  actions,
  onPlace,
  ...area
}: Omit<MenuContext, "chips"> & { session: SessionEntry } & Omit<
    ComponentProps<typeof ContextMenu>,
    "top" | "groups"
  >) {
  const chips = useKeys(mac);
  return (
    <ContextMenu
      top={{ kind: "header", ring: session.ring, name: session.name, folder: session.path }}
      groups={sessionMenu(session, {
        chips,
        mac,
        vimKeys,
        nudge,
        fold,
        actions,
        onPlace,
        ...(pinned === undefined ? {} : { pinned }),
        ...(groups && { groups }),
      })}
      {...area}
    />
  );
}

/** The window's sessions and what their menus do, for a place far from the sidebar that lists sessions too. */
export const SessionMenus = createContext<
  ({ sessions: readonly SessionEntry[] } & Pick<MenuContext, "mac" | "vimKeys" | "actions" | "onPlace">) | null
>(null);

/** A row that stands for the session `id`, with the menu its row in the sidebar has. */
export function MenuOfSession({
  id,
  ...area
}: { id: string } & Omit<ComponentProps<typeof ContextMenu>, "top" | "groups">) {
  const menus = useContext(SessionMenus);
  if (!menus) throw new Error("MenuOfSession is drawn outside SessionMenus");
  const { sessions, ...does } = menus;
  const session = sessions.find((s) => s.id === id);
  // Its row comes a moment after the session does.
  if (!session) return <div {...(area as ComponentProps<"div">)} />;
  return <RowMenu session={session} {...does} {...area} />;
}
