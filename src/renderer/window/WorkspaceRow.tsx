import type { ProviderId } from "@moonvane/core/protocol";
import { type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import type { Group } from "../../shared/workspaces.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import {
  ClashLines,
  ClockIcon,
  PathLine,
  PinIcon,
  PullIcon,
  RailWord,
  SessionRow,
  SinceLine,
  StatusLine,
  ThinRow,
  WorkLeftMarks,
} from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { isKey, useKeys } from "../bound-keys.js";
import { ProviderBadge, providerOf } from "../parts/provider-badge.js";
import type { SessionDrag } from "./drag.js";
import { fold, isShown, useFolded } from "./folded.js";
import type { Words as RailWords } from "./rail-words.js";
import { type Fold, foldAction, type RowActions, type RowGroups, RowMenu } from "./row-menu.js";
import type { Nudge } from "./row-order.js";
import { outOfFold, topsOf, treeOf } from "./sessions.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

/** Where a session works, as its row says it: "" under headings that say all of it. */
const whereOf = (s: SessionEntry) => s.where ?? s.path;

/** The order a row's ring picks from: what needs you first, as the status bar says it. */
const URGENCY: readonly RingState[] = ["waiting", "done", "working", "idle"];

/** The session that says most about a row: the first that waits, else that is done, else that works. */
export function leadOf(sessions: readonly SessionEntry[]): SessionEntry | undefined {
  return URGENCY.map((ring) => sessions.find((s) => s.ring === ring)).find(Boolean);
}

/** A row with several sessions in one line: "1 waits · 2 working", or Idle when none waits, is done or works. */
export function summaryOf(sessions: readonly SessionEntry[]): string {
  const count = (ring: RingState) => sessions.filter((s) => s.ring === ring).length;
  const parts = [
    count("waiting") && `${count("waiting")} waits`,
    count("done") && `${count("done")} done`,
    count("working") && `${count("working")} working`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Idle";
}

/** Shows a non-default provider pill ONLY when 2+ providers are running simultaneously (MP9, Direction E). */
function providerBadgeOf(
  session: SessionEntry,
  mixedProviders: boolean | undefined,
  defaultProvider: ProviderId | undefined,
): ReactNode {
  if (!mixedProviders) return undefined;
  const provider = providerOf(session.provider);
  return provider !== (defaultProvider ?? "claude") ? <ProviderBadge provider={provider} /> : undefined;
}

interface WorkspaceRowProps {
  row: WorkspaceEntry;
  selected: string | null;
  /** On the rail, the word under each session's ring; null beside a full sidebar's names. */
  words: RailWords | null;
  kbd?: string;
  /** True only when 2+ distinct providers are open across the sidebar. */
  mixedProviders?: boolean | undefined;
  /** The user's default provider from Settings; rows matching it never show a pill. */
  defaultProvider?: ProviderId | undefined;
  /** Settings › Vim's Vim keys: with them on, l and h step in and out as → and ← always do. */
  vimKeys: boolean;
  /** macOS: the menu's keys are ⌘'s, Ctrl's elsewhere. */
  mac: boolean;
  /** What the right-click menu of a session's row does. */
  actions: RowActions;
  onSelect: (id: string) => void;
  /** What is dragged (WS4): the row, up or down the list or its session onto a pane, or a slide-out member. */
  drag: SessionDrag;
  /** Whether the dragged row is over the list, where it is the gap it would land in. */
  lands: boolean;
  /** Your groups, which its menu moves it to. */
  groups: readonly Group[];
  /** Moves the workspace a place up or down; undefined for one that a drag can't move either. */
  nudge: Nudge | undefined;
  /** v, s or t on the row: its session (null on the row of a group or split, whose members pick one) goes beside, below or as a tab. */
  onPlace: (session: string | null, key: "v" | "s" | "t") => void;
}

const bare = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey);

/** v, s or t with no modifier, as the board's list takes them. */
function placeKeyOf(e: KeyboardEvent): "v" | "s" | "t" | null {
  return bare(e) && !e.shiftKey && (e.key === "v" || e.key === "s" || e.key === "t") ? e.key : null;
}

interface UnderProps {
  session: SessionEntry;
  mac: boolean;
  shown: boolean;
  vimKeys: boolean;
  actions: RowActions;
}

/**
 * What stands under a row of its own: a line to pick for each session its work would conflict with (board 1A), and
 * Diff since I looked on the shown row (board 3C). The rail has no room under a row, so the row holds the lines as
 * words too, and the styles show one of the two.
 */
function Under({ session, mac, shown, vimKeys, actions }: UnderProps) {
  const chips = useKeys(mac);
  const diff = shown && session.since !== undefined;
  if (!session.clashes && !diff) return null;
  return (
    <div className="kd-workspace-under">
      <ClashLines clashes={session.clashes} onPick={(clash) => actions.reviewClash(session.id, clash)} />
      {diff && (
        <Button
          variant="secondary"
          {...(vimKeys ? { kbd: chips("sidebar.diff") } : {})}
          onClick={() => actions.diffSince(session.id)}
        >
          Diff since I looked
        </Button>
      )}
    </div>
  );
}

type KeyContext = Pick<WorkspaceRowProps, "mac" | "vimKeys" | "actions" | "onPlace">;

/**
 * Whether the key was v, s or t, which places the row's session. Ahead of the window's listeners, so a view's own s
 * (Needs you's Skip) doesn't take it too. Single letters, so they act only with Settings › Vim's Vim keys on, as j and
 * k do.
 */
function places(session: string | null, e: KeyboardEvent, { vimKeys, onPlace }: KeyContext): boolean {
  const key = vimKeys ? placeKeyOf(e) : null;
  if (!key) return false;
  e.preventDefault();
  e.stopPropagation();
  onPlace(session, key);
  return true;
}

/** Whether the key was ⌥↑ or ⌥↓, which move the row's workspace. At the end of its group it stays, and so does the focus. */
export function nudges(nudge: Nudge | undefined, e: KeyboardEvent): boolean {
  if (!nudge || !e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return false;
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return false;
  e.preventDefault();
  nudge[e.key === "ArrowUp" ? "up" : "down"]?.();
  return true;
}

/** Whether the key was d, or what is bound to it, on a row that counts what changed since you looked: it opens that. */
function diffs(s: SessionEntry, e: KeyboardEvent, { mac, vimKeys, actions }: KeyContext): boolean {
  // Only with Vim keys on, as v, s and t.
  if (!vimKeys || s.since === undefined || !isKey(e.nativeEvent, "sidebar.diff", mac)) return false;
  e.preventDefault();
  e.stopPropagation();
  actions.diffSince(s.id);
  return true;
}

/** The way that ← and →, or h and l with Vim keys on, go in a tree; null for any other key. */
function wayOf(e: KeyboardEvent, vimKeys: boolean): "out" | "into" | null {
  if (!bare(e) || e.shiftKey) return null;
  if (e.key === "ArrowLeft" || (vimKeys && e.key === "h")) return "out";
  return e.key === "ArrowRight" || (vimKeys && e.key === "l") ? "into" : null;
}

/**
 * Whether the key was ← or →, or h or l with Vim keys on, in a tree of sessions. On its top row ← folds it and → shows it
 * again; elsewhere ← goes to the row over this one, and → to the first under it.
 */
function walks({ folded, onFold }: Fold, e: KeyboardEvent, vimKeys: boolean): boolean {
  const way = wayOf(e, vimKeys);
  if (!way) return false;
  const out = way === "out";
  const rows = [...(e.currentTarget.closest(".kd-workspace-led")?.querySelectorAll<HTMLElement>("[data-depth]") ?? [])];
  const at = rows.findIndex((row) => row.contains(e.currentTarget));
  const depth = (row: HTMLElement | undefined) => Number(row?.dataset.depth);
  const here = depth(rows[at]);
  if (here === 0 && out !== folded) onFold(out);
  else {
    const to = out ? rows.slice(0, at).findLast((row) => depth(row) < here) : rows[at + 1];
    if (!out && !(depth(to) > here)) return false;
    to?.querySelector<HTMLElement>(".kd-session, .kd-workspace-main")?.focus();
  }
  e.preventDefault();
  return true;
}

/** What a workspace's row has on it for the list: its id, and how it is drawn while it is dragged. */
interface Place {
  "data-row": string;
  "data-dragged": "gap" | "away" | undefined;
}

function placeOf(row: WorkspaceEntry, drag: SessionDrag, lands: boolean): Place {
  const dragged = lands ? "gap" : "away";
  return { "data-row": row.id, "data-dragged": drag.row === row.id ? dragged : undefined };
}

interface PlainRowProps extends Omit<WorkspaceRowProps, "row" | "kbd" | "lands" | "nudge" | "groups"> {
  session: SessionEntry;
  kbd: string | undefined;
  /** It stands under the row of the one that started it, or the cloud session's it goes on from. */
  listed?: boolean;
  /** How many rows of its tree are over it, 0 for the top one; absent outside a tree. */
  depth?: number;
  /** How many steps in its one line stands (board SU-tree); absent for a row that says all of it. */
  thin?: number | undefined;
  /** What the one that started it is called. */
  under?: string | undefined;
  /** What its row calls it in place of its name. */
  called?: string | undefined;
  /** Whether its workspace is pinned. */
  pinned: boolean;
  groups: RowGroups;
  /** The workspace that a drag of this row moves; absent on one listed under another. */
  moves?: string;
  nudge?: Nudge | undefined;
  /** What tells the list which workspace's row this is; absent where others stand with it. */
  place?: Place;
  /** How the sessions of its workspace are folded; absent where none stands under another. */
  fold?: Fold | undefined;
}

/** A session in a row of its own: alone in its workspace, over those it started, or listed under the one that did. */
function PlainRow({
  session,
  kbd,
  listed,
  called,
  pinned,
  groups,
  moves,
  nudge,
  place,
  fold,
  depth,
  thin,
  under,
  ...p
}: PlainRowProps) {
  const { selected, words, mixedProviders, defaultProvider, vimKeys, mac, actions, onSelect, drag, onPlace } = p;
  const own = fold && !listed ? fold : undefined;
  // Folded, the first row stands for all of them.
  const current = isShown(session, selected) || own?.holds === true;
  const badge = providerBadgeOf(session, mixedProviders, defaultProvider);
  const onKeyDown = (e: KeyboardEvent) =>
    nudges(nudge, e) || (fold && walks(fold, e, vimKeys)) || diffs(session, e, p) || places(session.id, e, p);
  if (thin !== undefined) {
    const { ring, status, age, name, short = name, checked, clashes } = session;
    return (
      <RowMenu
        className="kd-workspace kd-workspace-thin"
        style={{ "--steps": thin } as CSSProperties}
        data-depth={depth}
        {...{ session, mac, vimKeys, pinned, groups, actions, onPlace }}
        {...drag.source(session.id)}
      >
        <ThinRow
          {...{
            // What a review reads is over it, or its whole name says it.
            name: under === undefined ? name : short,
            word: words?.get(session.id)?.word,
            state: ring,
            status,
            age,
            badge,
            checked,
            clashes,
            under,
            selected: current,
            onKeyDown,
          }}
          onSelect={() => onSelect(session.id)}
        />
        <Under mac={mac} session={session} shown={session.id === selected} vimKeys={vimKeys} actions={actions} />
      </RowMenu>
    );
  }
  return (
    <RowMenu
      className={listed || called !== undefined ? "kd-workspace kd-workspace-listed" : "kd-workspace"}
      fold={own}
      session={session}
      mac={mac}
      vimKeys={vimKeys}
      pinned={pinned}
      groups={groups}
      nudge={nudge}
      actions={actions}
      onPlace={onPlace}
      data-depth={depth}
      {...place}
      {...(called === undefined && drag.source(session.id, moves))}
    >
      <SessionRow
        name={called ?? session.name}
        word={words?.get(session.id)?.word}
        state={session.ring}
        status={session.status}
        age={session.age}
        steps={session.steps}
        badge={badge}
        path={whereOf(session)}
        folder={session.folder}
        checked={session.checked}
        since={session.since}
        clashes={session.clashes}
        branch={session.branch}
        workLeft={session.workLeft}
        plan={session.earlierPhases !== undefined}
        pull={session.pull === true}
        scheduled={session.scheduled === true}
        own={session.own === true}
        server={session.server !== undefined}
        // The pin is the workspace's, so its first row says it for all of them.
        pinned={pinned && (!listed || called !== undefined)}
        selected={current}
        {...(kbd ? { kbd } : {})}
        onSelect={() => onSelect(session.id)}
        onKeyDown={onKeyDown}
      />
      <Under mac={mac} session={session} shown={session.id === selected} vimKeys={vimKeys} actions={actions} />
      {own && <FoldButton {...own} />}
    </RowMenu>
  );
}

/** The arrow on a row with sessions under it (board CO-folded): it points down while they show. */
function FoldButton(fold: Fold) {
  const { label, onSelect } = foldAction(fold);
  return (
    <button
      type="button"
      className="kd-workspace-fold"
      aria-expanded={!fold.folded}
      aria-label={label}
      title={label}
      onClick={onSelect}
    >
      <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-workspace-chevron">
        <path d="M6 4l4 4-4 4" />
      </svg>
    </button>
  );
}

interface TreeRowsProps
  extends Omit<PlainRowProps, "session" | "kbd" | "nudge" | "listed" | "depth" | "thin" | "under" | "fold"> {
  row: WorkspaceEntry;
  /** The row over them all, which gets how they are folded; it is that of the one that leads them, or of a group or split. */
  top: (fold: Fold | undefined) => ReactNode;
}

/**
 * A workspace's row with its sessions in a tree under it (board SU-tree), unless you folded them. A coordinator's own say
 * all of theirs (board CO-working); every other has one line, a step in from the one that started it.
 */
function TreeRows({ row, top, place, ...plain }: TreeRowsProps) {
  const folded = useFolded()(row);
  const link = row.sessions[0]?.link;
  const leads = topsOf(row.sessions).length === 1;
  const led = row.focus.coordinator === true;
  // Where one stands that needs you while the others are folded: a step in, which is after a coordinator's own.
  const out = led ? 2 : 1;
  const under = treeOf(row.sessions).flatMap(({ session, depth }) => {
    const at = leads ? depth : depth + 1;
    return at === 0 || (folded && !outOfFold(row, session)) ? [] : [{ session, depth: folded ? out : at }];
  });
  const holds =
    folded &&
    row.sessions.some((s) => isShown(s, plain.selected)) &&
    !under.some(({ session }) => isShown(session, plain.selected));
  const its = link === undefined ? undefined : { folded, holds, onFold: (on: boolean) => fold(link, on) };
  return (
    <section
      className="kd-workspace-led"
      aria-label={`${row.focus.name} and its sessions`}
      data-coordinator={led || undefined}
      {...place}
    >
      {top(its)}
      {under.map(({ session, depth }) => {
        const thin = led ? depth - 1 : depth;
        return (
          <PlainRow
            key={session.id}
            {...{ session, depth, ...plain }}
            kbd={undefined}
            listed
            fold={its}
            thin={thin === 0 ? undefined : thin}
            under={row.sessions.find((s) => s.id === session.startedBy)?.name}
          />
        );
      })}
    </section>
  );
}

/** A cloud session's row (board CL-rows): no pane takes it and it takes no session, so it is neither dragged nor dropped on. */
function CloudRow(
  p: Pick<WorkspaceRowProps, "selected" | "words" | "vimKeys" | "mac" | "actions" | "onSelect"> & {
    session: SessionEntry;
    kbd: string | undefined;
  },
) {
  const { session, kbd } = p;
  return (
    <RowMenu
      className="kd-workspace kd-workspace-cloud"
      session={session}
      mac={p.mac}
      vimKeys={p.vimKeys}
      actions={p.actions}
      onPlace={() => undefined}
    >
      <SessionRow
        name={session.name}
        word={p.words?.get(session.id)?.word}
        state={session.ring}
        status={session.status}
        age={session.age}
        pushed={session.pushed}
        home={session.home}
        path={whereOf(session)}
        selected={session.id === p.selected}
        {...(kbd ? { kbd } : {})}
        onSelect={() => p.onSelect(session.id)}
      />
    </RowMenu>
  );
}

/** A row's two-line words beside its ring or map: the focused session's name, the row's tag, a summary and a path. */
function Words({
  row,
  tag,
  mixedProviders,
  defaultProvider,
}: {
  row: WorkspaceEntry;
  tag: string;
  mixedProviders: boolean | undefined;
  defaultProvider: ProviderId | undefined;
}) {
  const more = topsOf(row.sessions).length - 1;
  return (
    <span className="kd-workspace-words">
      <span className="kd-session-name">
        {row.pinned !== undefined && <PinIcon />}
        {row.focus.pull && <PullIcon />}
        {row.focus.scheduled && <ClockIcon />}
        {row.focus.name} +{more} <span className="kd-workspace-tag">{tag}</span>
      </span>
      <span className="kd-session-status">
        <span>{summaryOf(row.sessions)}</span>
        {providerBadgeOf(row.focus, mixedProviders, defaultProvider)}
        {whereOf(row.focus) === "" && <WorkLeftMarks workLeft={row.focus.workLeft} />}
      </span>
      <PathLine
        path={whereOf(row.focus)}
        folder={row.focus.folder}
        workLeft={row.focus.workLeft}
        branch={row.focus.branch}
      />
    </span>
  );
}

/** The split's pane map: a small box per pane with its shown session's ring, the focused pane outlined. */
function PaneMap({ row, onSelect }: { row: WorkspaceEntry; onSelect: (id: string) => void }) {
  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
  return (
    <span className="kd-workspace-map">
      {row.panes.map((p) => (
        <button
          key={p.id}
          type="button"
          tabIndex={-1}
          className="kd-workspace-cell"
          aria-label={`Show ${p.active.name}`}
          data-focus={p.tabs.some((t) => t.id === row.focus.id) || undefined}
          style={{ left: pct(p.x), top: pct(p.y), width: pct(p.w), height: pct(p.h) }}
          onClick={() => onSelect(p.active.id)}
        >
          <StatusRing state={leadOf(p.tabs)?.ring ?? "idle"} size={12} />
        </button>
      ))}
    </span>
  );
}

/**
 * One row of WORKSPACES (board *Workspace · A*): a session alone as a session row; a group (one pane, several tabs)
 * with stacked rings; a split with its pane map. A row with several sessions slides its members out to the right
 * while the pointer or keyboard focus is on it; l or → steps into them, h, ← or Esc back. Once a
 * session in it stands under another, the row lists them under it instead (boards CO-working and SU-tree).
 */
export function WorkspaceRow({
  row,
  selected,
  words,
  kbd,
  mixedProviders,
  defaultProvider,
  vimKeys,
  mac,
  actions,
  onSelect,
  drag,
  lands,
  groups: list,
  nudge,
  onPlace,
}: WorkspaceRowProps) {
  const [within, setWithin] = useState(false);
  const self = useRef<HTMLDivElement>(null);
  const current = row.sessions.some((s) => s.id === selected || s.earlierPhases?.some((e) => e.id === selected));
  const pinned = row.pinned !== undefined;
  const only = row.sessions.length === 1 ? row.sessions[0] : undefined;
  const place = placeOf(row, drag, lands);
  const groups: RowGroups = { list, its: list.find((g) => g.id === row.group)?.id };
  const plain = {
    selected,
    words,
    mixedProviders,
    defaultProvider,
    vimKeys,
    mac,
    actions,
    onSelect,
    drag,
    onPlace,
    pinned,
    groups,
  };
  if (only?.cloud) return <CloudRow session={only} {...{ selected, words, vimKeys, mac, actions, onSelect, kbd }} />;
  if (only && row.under) return <PlainRow session={only} {...plain} kbd={kbd} listed called={row.under.name} />;
  if (only) return <PlainRow session={only} {...plain} kbd={kbd} moves={row.id} nudge={nudge} place={place} />;
  const tops = topsOf(row.sessions);
  if (tops.length === 1) {
    const top = (its: Fold | undefined) => (
      <PlainRow
        session={row.focus}
        {...plain}
        {...{ kbd, nudge }}
        depth={0}
        fold={its}
        moves={row.id}
        called={row.under?.name}
      />
    );
    return <TreeRows {...{ row, top, place, ...plain }} />;
  }
  const split = row.panes.length > 1;
  // l steps into the members, which CSS shows while focus is in the row, at the session the row focuses.
  const into = (e: KeyboardEvent) => {
    if (
      nudges(nudge, e) ||
      places(null, e, plain) ||
      (e.key !== "ArrowRight" && !(vimKeys && e.key === "l")) ||
      !bare(e)
    )
      return;
    e.preventDefault();
    const buttons = self.current?.querySelectorAll<HTMLElement>(".kd-workspace-member");
    buttons?.[Math.max(0, row.sessions.indexOf(row.focus))]?.focus();
  };
  // Whether focus is still in the row once it leaves one of its buttons, for aria-expanded.
  const left = (e: FocusEvent) =>
    setWithin(e.relatedTarget instanceof Node && self.current?.contains(e.relatedTarget) === true);
  const back = (s: SessionEntry, e: KeyboardEvent) => {
    if (diffs(s, e, plain) || places(s.id, e, plain)) return;
    const out = e.key === "ArrowLeft" || e.key === "Escape" || (vimKeys && e.key === "h");
    if (!out || !bare(e)) return;
    e.preventDefault();
    self.current?.querySelector<HTMLElement>(".kd-workspace-main")?.focus();
  };
  /** The row itself, over its tree with how `its` sessions are folded, or beside its slide-out without. */
  const own = (its?: Fold) => (
    <RowMenu
      className="kd-workspace-row"
      aria-current={(its ? its.holds : current) || undefined}
      session={row.focus}
      mac={mac}
      vimKeys={vimKeys}
      pinned={pinned}
      groups={groups}
      nudge={nudge}
      fold={its}
      actions={actions}
      onPlace={onPlace}
      {...drag.source(null, row.id)}
    >
      {split ? (
        <PaneMap row={row} onSelect={onSelect} />
      ) : (
        <span className="kd-workspace-stack" aria-hidden="true">
          <StatusRing state="idle" size={14} />
          <StatusRing state={leadOf(row.sessions)?.ring ?? "idle"} size={14} />
        </span>
      )}
      <RailWord word={words?.get(row.focus.id)?.word} />
      <button
        type="button"
        className="kd-workspace-main"
        aria-expanded={its ? undefined : within}
        onClick={() => onSelect(row.focus.id)}
        onKeyDown={its ? (e) => nudges(nudge, e) || places(null, e, plain) || walks(its, e, vimKeys) : into}
        onFocus={() => setWithin(true)}
        onBlur={left}
      >
        <Words
          row={row}
          tag={split ? `${row.panes.length} panes` : `group · ${tops.length}`}
          mixedProviders={mixedProviders}
          defaultProvider={defaultProvider}
        />
        <span className="kd-workspace-end">
          {kbd && <Kbd keys={kbd} />}
          {!split && !its && (
            <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-workspace-chevron">
              <path d="M6 4l4 4-4 4" />
            </svg>
          )}
        </span>
      </button>
    </RowMenu>
  );
  const members = (
    <div className="kd-workspace-fly" data-nav-list=".kd-workspace-member">
      <div className="kd-workspace-fly-head">
        <span className="kd-sidebar-caps">{`${row.focus.name} · ${tops.length}`}</span>
        <Kbd keys={vimKeys ? "l" : "→"} />
      </div>
      {tops.map((s) => (
        <RowMenu
          key={s.id}
          session={s}
          mac={mac}
          vimKeys={vimKeys}
          pinned={pinned}
          groups={groups}
          actions={actions}
          onPlace={onPlace}
          // The member itself is the area, so the slide-out's list holds only its members.
          render={<button type="button" />}
          className="kd-workspace-member"
          aria-current={s.id === selected || undefined}
          onClick={() => onSelect(s.id)}
          onKeyDown={(e) => back(s, e)}
          onFocus={() => setWithin(true)}
          onBlur={left}
          {...drag.source(s.id)}
        >
          <StatusRing state={s.ring} size={14} />
          <span className="kd-workspace-words">
            <span className="kd-session-name">
              {s.pull && <PullIcon />}
              {s.scheduled && <ClockIcon />}
              {s.name}
            </span>
            <StatusLine
              status={s.status}
              age={s.age}
              steps={s.steps}
              badge={providerBadgeOf(s, mixedProviders, defaultProvider)}
              pull={s.pull}
              own={s.own}
              server={s.server !== undefined}
              checked={s.checked}
              workLeft={whereOf(s) === "" ? s.workLeft : undefined}
            />
            <SinceLine since={s.since} />
            <ClashLines clashes={s.clashes} />
            <PathLine path={whereOf(s)} folder={s.folder} workLeft={s.workLeft} branch={s.branch} />
          </span>
          {/* The rail's row has no room for the key, which opens the session the row focuses. */}
          {words && kbd && s.id === row.focus.id && <Kbd keys={kbd} />}
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-workspace-grip">
            <circle cx="6" cy="4" r="1.2" />
            <circle cx="10" cy="4" r="1.2" />
            <circle cx="6" cy="8" r="1.2" />
            <circle cx="10" cy="8" r="1.2" />
            <circle cx="6" cy="12" r="1.2" />
            <circle cx="10" cy="12" r="1.2" />
          </svg>
        </RowMenu>
      ))}
      <div className="kd-workspace-fly-foot">
        <span className="kd-workspace-fly-drag">Drag onto a pane to place it</span>
        <Kbd keys="↵" />
        <span>open</span>
        <Kbd keys={vimKeys ? "h" : "←"} />
        <span>back</span>
      </div>
    </div>
  );
  if (tops.length < row.sessions.length) {
    const top = (its: Fold | undefined) => (
      <div ref={self} className="kd-workspace" data-depth={0}>
        {own(its)}
        {its && <FoldButton {...its} />}
        {/* The rail has no words in the row, and says there what its own sessions are. */}
        {words && members}
      </div>
    );
    return <TreeRows {...{ row, top, place, ...plain }} />;
  }
  return (
    <div ref={self} className="kd-workspace" {...place}>
      {own()}
      {members}
    </div>
  );
}
