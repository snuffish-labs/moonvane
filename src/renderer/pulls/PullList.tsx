// The pull requests by what to do next, as one list (plan PL2, boards PL-*): a sentence on top, then the groups of
// next.ts, each row with its repository, why it stands there and how long it takes (board GH-pulls). Groups that need nothing from you are folded to a line.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { Check, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { markedRuns } from "../find/marked-runs.js";
import { type Column, GroupedList, ListFold, ListFolds, ListGroup, ListRow, ListTogether } from "../list/ListGroup.js";
import { Avatar } from "../parts/Avatar.js";
import { Read } from "./FoundCells.js";
import { numberOf } from "./host.js";
import { foldOf, type Lead } from "./lead.js";
import { keyOf, NEXT_GROUPS, type NextGroup, type NextPull, type Reason, together } from "./next.js";
import { ViewedRing } from "./ViewedRing.js";
import { repositoryOf, type Section, type View } from "./view.js";
import "./pull-list.css";

/** Their names aren't written over them: each says what it is. */
const COLUMNS: readonly Column[] = [{ name: "To read", width: "88px", numeric: true, quiet: true }];

/** The groups that need nothing from you, so they may be folded. */
type Folding = "others" | "deps" | "drafts";
export const folding = (group: NextGroup): group is Folding =>
  group === "others" || group === "deps" || group === "drafts";

/** What an update that passed says. */
const PASSED: Reason = { why: "rest", text: "Build passed", tone: null };

/** Up to this many pull requests, all of them show: a short list has nothing to win by folding. */
const SHORT = 6;

/** Which groups you opened or folded yourself; the others follow what the list holds. */
export type Folds = Partial<Record<Folding, boolean>>;

/** What a picked line is, besides a pull request's key: a folded group's. */
export const foldKey = (group: NextGroup) => `fold:${group}`;

/** Whether a group can be folded: `only` is a tab that lists one kind, where nothing is in the way. */
export const canFold = (group: NextGroup, only: boolean) => !only && folding(group);

/**
 * What makes room for every group: a list of one kind (`only`), or a window with room for them all (`roomy`). `beside`:
 * the picked one stands beside the list, and `wide` in two columns. `mixed`: grouped by something else than what to do next, so the updates to
 * review in one go stand apart.
 */
export type Room = { only: boolean; roomy: boolean; beside: boolean; wide: boolean; mixed: boolean };

/** Whether a group is folded: as you left it, else when the list is long and something in it needs you more. */
function isFolded(group: NextGroup, entries: NextPull[], folds: Folds, room: Room): boolean {
  if (room.only || !folding(group)) return false;
  const needed = entries.some((e) => !folding(e.group));
  return folds[group] ?? (!room.roomy && entries.length > SHORT && (group !== "others" || needed));
}

/** The folds that make sure the pull request with `key` shows. */
export function unfolded(entries: NextPull[], key: string | null): Folds {
  const group = entries.find((e) => keyOf(e.pull) === key)?.group;
  return group && folding(group) ? { [group]: false } : {};
}

/** A line J and K stop at: a pull request, a folded group, or the one over the updates that go `together`. */
export type Line = { key: string; group: NextGroup; pull: InboxPull | null; together?: InboxPull[] };

/** What a picked line is when it stands for the updates to review in one go. */
const TOGETHER = "together";

/** The lines as the list draws them: the open groups' rows, then the folded groups. */
export function linesOf(entries: NextPull[], folds: Folds, room: Room): Line[] {
  const folded = (group: NextGroup) => isFolded(group, entries, folds, room);
  const batch = folded("deps") || room.mixed ? [] : together(entries);
  return [
    ...entries
      .filter((e) => !folded(e.group))
      .flatMap((e): Line[] => [
        ...(e.pull === batch[0] ? [{ key: TOGETHER, group: e.group, pull: null, together: batch }] : []),
        { key: keyOf(e.pull), group: e.group, pull: e.pull },
      ]),
    ...NEXT_GROUPS.filter((g) => folded(g.group) && entries.some((e) => e.group === g.group)).map((g) => ({
      key: foldKey(g.group),
      group: g.group,
      pull: null,
    })),
  ];
}

/** Something is on its way; it stands still, as waiting does. */
export const RunningRing = () => (
  <svg className="kd-pull-running" width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 4.2a3.8 3.8 0 0 1 0 7.6Z" />
  </svg>
);

/** `viewed`: you have started on it, so its ring says how far you are. `on`: it builds on the row above. */
function Why(props: { reason: Reason | null; quiet: boolean; viewed: InboxPull["viewed"]; on: boolean }) {
  const { reason, quiet, viewed, on } = props;
  // A draft can build on another with nothing else to say.
  if (!reason) return on && <Elbow />;
  return (
    <span
      className="kd-pull-why"
      data-tone={reason.tone ?? undefined}
      data-quiet={quiet || undefined}
      title={reason.text}
    >
      {on && <Elbow />}
      {viewed && <ViewedRing {...viewed} />}
      {reason.tone === "error" && <X aria-hidden="true" />}
      {reason.tone === "success" && <Check aria-hidden="true" />}
      {reason.text}
    </span>
  );
}

/** Before the reason of a row that builds on the one above it, which its reason says in words. */
const Elbow = () => (
  <svg className="kd-pull-elbow" width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
    <path d="M3 0v6a2 2 0 0 0 2 2h7" />
  </svg>
);

/** Who wrote it, by picture; the row says the name after its title. */
const Author = ({ pull }: { pull: InboxPull }) => (
  <span className="kd-pull-author" data-you={pull.group === "yours" || undefined} title={pull.author.name}>
    <Avatar name={pull.author.name} avatar={pull.author.avatar} />
  </span>
);

/** The ring a row's menu header wears: waiting on you, or not. */
const MENU_RINGS: Record<NextGroup, RingState> = {
  review: "waiting",
  stuck: "waiting",
  ready: "done",
  others: "idle",
  deps: "idle",
  drafts: "idle",
};

const needsYou = (e: NextPull) => e.group === "review" || e.group === "stuck";

const Marked = ({ runs }: { runs: ReturnType<typeof markedRuns> }) =>
  runs.map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text));

export function PullList(props: {
  /** The groups as the view arranges them, narrowed to the shown tab. */
  sections: Section[];
  by: View["group"];
  /** The one repository that shows, by `repositoryOf`, if there is only one: naming it on every row is noise. */
  only: string | null;
  /** The sentence on top, and the line under it. */
  lead: Lead;
  /** The words you look for, marked in the titles; none while you don't. */
  words: string[];
  /** What stands between them and the list. */
  children: ReactNode;
  now: number;
  /** The picked line: a pull request's key, or a folded group's `foldKey`. */
  picked: string | null;
  onPick: (key: string) => void;
  folds: Folds;
  onFold: (group: NextGroup, folded: boolean) => void;
  room: Room;
  /** The pull request open in place, by key; undefined where the picked one stands beside the list instead. */
  opened: string | null | undefined;
  /** A click on a row with none beside the list: opens it in place, or closes it. */
  onOpen: (key: string) => void;
  /** What opens a row beside whose list the picked one stands: starts its review. */
  onReview: (pull: InboxPull) => void;
  /** Reviews these one after another. */
  onTogether: (pulls: InboxPull[]) => void;
  /** The open row's body. */
  body: (entry: NextPull) => ReactElement;
  /** What stands in the place of a row's reason while its next step is on its way. */
  doing: (entry: NextPull) => string | null;
  menu: (entry: NextPull) => readonly (readonly MenuAction[])[];
}) {
  const {
    sections,
    by,
    only,
    lead,
    words,
    children,
    now,
    picked,
    onPick,
    folds,
    onFold,
    room,
    opened,
    onOpen,
    onReview,
    onTogether,
    body,
    doing,
    menu,
  } = props;
  const entries = sections.flatMap((s) => s.rows);
  // One by what's next holds one group; the others mix them, and don't fold.
  const groups = sections.map((s) => ({ ...s, group: room.mixed ? null : (s.rows[0]?.group ?? null) }));
  const folded = groups.filter((g) => g.group && isFolded(g.group, entries, folds, room));
  const open = groups.filter((g) => !folded.includes(g));
  const authored = (group: NextGroup) =>
    by === "repository" || (by === "next" && (group === "review" || group === "others" || group === "deps"));
  const reasonOf = (entry: NextPull) => {
    const { pull, group, on } = entry;
    const now = doing(entry);
    if (now) return now;
    // An update that passed, and is new to you, says why it can go.
    const reason = entry.reason ?? (group === "deps" ? PASSED : null);
    const viewed = group === "review" || group === "deps" ? pull.viewed : undefined;
    return (
      <Why
        reason={reason}
        quiet={folding(group) && !(group === "deps" && reason?.tone)}
        viewed={viewed}
        on={on !== null}
      />
    );
  };
  const note = (entry: NextPull) => (
    <>
      {authored(entry.group) && <span className="kd-sr-only">by {entry.pull.author.name} </span>}
      {reasonOf(entry)}
    </>
  );
  const batch = room.mixed ? [] : together(entries);
  const row = (entry: NextPull) => {
    const p = entry.pull;
    const key = keyOf(p);
    return (
      <ListRow
        key={key}
        // In a group of one person's, saying so on every row is noise.
        icon={authored(entry.group) && <Author pull={p} />}
        title={p.title}
        marked={words.length > 0 && <Marked runs={markedRuns(p.title, words)} />}
        number={numberOf(p)}
        under={{ place: repositoryOf(p).id === only ? null : p.repository, note: note(entry) }}
        picked={key === picked}
        onFocus={() => onPick(key)}
        onOpen={() => (room.beside ? onReview(p) : onOpen(key))}
        onPick={room.beside ? () => onPick(key) : undefined}
        columns={COLUMNS}
        cells={[<Read key="read" pull={p} />]}
        {...(opened === undefined ? {} : { body: key === opened ? body(entry) : null })}
        menu={{
          top: {
            kind: "header",
            ring: MENU_RINGS[entry.group],
            name: p.title,
            folder: `${p.repository} ${numberOf(p)}`,
          },
          groups: menu(entry),
        }}
      />
    );
  };
  return (
    <>
      <div className="kd-pull-top" data-done={lead.done} role={words.length > 0 ? "status" : undefined}>
        {lead.done && <EmptyPicture scene="calm" />}
        <div>
          <h2 className="kd-pull-lead">{lead.lead}</h2>
          {lead.sub && <p className="kd-pulls-note">{lead.sub}</p>}
        </div>
      </div>
      {children}
      <GroupedList columns={COLUMNS} mark="var(--control-sm)">
        {open.map(({ key, group, title, rows }) => (
          <ListGroup
            key={key}
            title={title}
            count={rows.length}
            icon={rows.some(needsYou) && <StatusRing state="waiting" size={12} />}
            {...(group && canFold(group, room.only) ? { onFold: () => onFold(group, true) } : {})}
          >
            {batch.length > 0 && group === "deps" && (
              <ListTogether
                title={`${batch.length} passed and can be reviewed in one go`}
                action={`Review ${batch.length} together`}
                picked={picked === TOGETHER}
                onFocus={() => onPick(TOGETHER)}
                onOpen={() => onTogether(batch)}
              >
                {rows.filter((e) => batch.includes(e.pull)).map(row)}
              </ListTogether>
            )}
            {rows.filter((e) => group !== "deps" || !batch.includes(e.pull)).map(row)}
          </ListGroup>
        ))}
        {folded.length > 0 && (
          <ListFolds title="Later">
            {folded.map(({ key, group, rows }) => (
              <ListFold
                key={key}
                {...foldOf(group as Folding, rows, now)}
                picked={foldKey(group as Folding) === picked}
                onFocus={() => onPick(foldKey(group as Folding))}
                onOpen={() => onFold(group as Folding, false)}
              />
            ))}
          </ListFolds>
        )}
      </GroupedList>
    </>
  );
}
