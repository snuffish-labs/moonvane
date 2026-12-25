// The pull requests by what to do next, as one list (plan PL2, boards PL-*): a sentence on top, then the groups of
// next.ts on shared columns. Groups that need nothing from you are folded to a line.

import type { InboxPull, Vote } from "@moonvane/azure-devops/protocol";
import { Check, X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import {
  Chevron,
  type Column,
  GroupedList,
  ListFold,
  ListFolds,
  ListGroup,
  ListRow,
  ListTogether,
} from "../list/ListGroup.js";
import { ageOf } from "../window/sessions.js";
import { Avatar } from "./Avatar.js";
import { Found, ToRead } from "./FoundCells.js";
import { markedRuns } from "./find.js";
import { toRead } from "./found.js";
import { foldOf, type Lead } from "./lead.js";
import { keyOf, NEXT_GROUPS, type NextGroup, type NextPull, type Reason, shortName, together, voters } from "./next.js";
import { ViewedRing } from "./ViewedRing.js";
import type { Section, View } from "./view.js";
import "./pull-list.css";

const COLUMNS: readonly Column[] = [
  { name: "Author", width: "80px", narrow: "var(--control-sm)", ultra: "120px", quiet: true },
  { name: "Why", width: "minmax(0, 204px)", narrow: "minmax(0, 220px)", ultra: "240px" },
  { name: "Repository", width: "110px", ultraOnly: true },
  { name: "To read", width: "50px", ultra: "70px", wideOnly: true },
  { name: "Claude found", width: "96px", ultra: "120px", wideOnly: true },
  { name: "Build", width: "34px", ultra: "60px" },
  { name: "Votes", width: "52px" },
  { name: "Comments", width: "56px", wideOnly: true },
  { name: "Age", width: "40px", numeric: true, wideOnly: true },
];

/** With only your own listed, no row has what Claude read: the room is the next step's. */
const OWN_COLUMNS = COLUMNS.map((c) =>
  c.name === "To read" ? { ...c, name: "Next step" } : c.name === "Claude found" ? { ...c, quiet: true } : c,
);

/** The groups that need nothing from you, so they may be folded. */
type Folding = "others" | "deps" | "drafts";
const folding = (group: NextGroup): group is Folding => group === "others" || group === "deps" || group === "drafts";

/** Up to this many pull requests, all of them show: a short list has nothing to win by folding. */
const SHORT = 6;

/** Which groups you opened or folded yourself; the others follow what the list holds. */
export type Folds = Partial<Record<Folding, boolean>>;

/** What a picked line is, besides a pull request's key: a folded group's. */
export const foldKey = (group: NextGroup) => `fold:${group}`;

/** Whether a group can be folded: `only` is a tab that lists one kind, where nothing is in the way. */
export const canFold = (group: NextGroup, only: boolean) => !only && folding(group);

/**
 * What makes room for every group: a list of one kind (`only`), or a window wide enough to show others' too. `beside`:
 * the picked one stands beside the list. `mixed`: grouped by something else than what to do next, so the updates to
 * review in one go stand apart.
 */
export type Room = { only: boolean; beside: boolean; wide: boolean; mixed: boolean };

/** Whether a group is folded: as you left it, else when the list is long and something in it needs you more. */
function isFolded(group: NextGroup, entries: NextPull[], folds: Folds, room: Room): boolean {
  if (room.only || !folding(group)) return false;
  const needed = entries.some((e) => !folding(e.group));
  return folds[group] ?? (entries.length > SHORT && (group !== "others" || (needed && !room.wide)));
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

const VOTES: Record<Vote, string> = {
  10: "approved",
  5: "approved with suggestions",
  0: "no vote yet",
  [-5]: "waits for author",
  [-10]: "rejected",
};

/** A vote's mark: ticked, crossed, on hold, or an empty ring until there is one. */
function VoteMark({ vote }: { vote: Vote }) {
  if (vote > 0) return <StatusRing state="done" size={14} />;
  if (vote === -10) return <StatusRing state="error" size={14} />;
  if (vote === 0) return <StatusRing state="idle" size={14} />;
  return (
    <svg className="kd-ring" data-state="idle" width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M6.3 5.7v4.6M9.7 5.7v4.6" />
    </svg>
  );
}

/** As many marks as the column holds; more are counted. */
const MARKS = 3;

function Votes({ pull }: { pull: InboxPull }) {
  const all = voters(pull);
  const said = all.map((r) => `${r.id === pull.me ? "You" : r.name}: ${VOTES[r.vote]}`).join(", ");
  const marks = all.length > MARKS ? all.slice(0, MARKS - 1) : all;
  return (
    <span className="kd-pull-votes" role="img" aria-label={said || "No reviewers"} title={said || undefined}>
      {marks.map((r) => (
        <VoteMark key={r.id} vote={r.vote} />
      ))}
      {marks.length < all.length && `+${all.length - marks.length}`}
    </span>
  );
}

const BUILDS = { passed: "Build passed", failed: "Build failed", running: "Build running" } as const;

/** Something is on its way; it stands still, as waiting does. */
export const RunningRing = () => (
  <svg className="kd-pull-running" width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 4.2a3.8 3.8 0 0 1 0 7.6Z" />
  </svg>
);

/** The build: a pass is quiet, since it asks nothing of you. */
function Build({ checks }: { checks: InboxPull["checks"] }) {
  if ("error" in checks) return <span title={`Couldn't read the checks: ${checks.error}`}>?</span>;
  if (checks.build === "none") return null;
  return (
    <span className="kd-pull-build" role="img" aria-label={BUILDS[checks.build]} title={BUILDS[checks.build]}>
      {checks.build === "passed" && <Check aria-hidden="true" />}
      {checks.build === "failed" && <StatusRing state="error" size={14} />}
      {checks.build === "running" && <RunningRing />}
    </span>
  );
}

/** The open comments; none are left out, as nothing to see. */
function Comments({ comments }: { comments: InboxPull["comments"] }) {
  if ("error" in comments) return <span title={`Couldn't read the comments: ${comments.error}`}>?</span>;
  if (comments.open === 0) return null;
  return <span className="kd-pull-comments">{comments.open}</span>;
}

/** `viewed`: you have started on it, so its ring says how far you are. */
function Why(props: { reason: Reason | null; quiet: boolean; viewed: InboxPull["viewed"] }) {
  const { reason, quiet, viewed } = props;
  if (!reason) return null;
  return (
    <span
      className="kd-pull-why"
      data-tone={reason.tone ?? undefined}
      data-quiet={quiet || undefined}
      title={reason.text}
    >
      {viewed && <ViewedRing {...viewed} />}
      {reason.tone === "error" && <X aria-hidden="true" />}
      {reason.tone === "success" && <Check aria-hidden="true" />}
      {reason.text}
    </span>
  );
}

/** Before a row that builds on the one above it, which its reason says in words. */
const Elbow = () => (
  <svg className="kd-pull-elbow" width={14} height={14} viewBox="0 0 14 14" aria-hidden="true">
    <path d="M3 0v6a2 2 0 0 0 2 2h7" />
  </svg>
);

const Author = ({ pull }: { pull: InboxPull }) => (
  <span className="kd-pull-author" title={pull.author.name}>
    <Avatar name={pull.author.name} avatar={pull.author.avatar} />
    <span>{pull.group === "yours" ? "You" : shortName(pull.author.name)}</span>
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
  /** What to do about a row next, where a button does it; it takes the place of what Claude read. */
  step: (entry: NextPull) => ReactElement | null;
  menu: (entry: NextPull) => readonly (readonly MenuAction[])[];
}) {
  const {
    sections,
    by,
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
    step,
    menu,
  } = props;
  const entries = sections.flatMap((s) => s.rows);
  const columns = entries.every((e) => e.pull.group === "yours") ? OWN_COLUMNS : COLUMNS;
  // One by what's next holds one group; the others mix them, and don't fold.
  const groups = sections.map((s) => ({ ...s, group: room.mixed ? null : (s.rows[0]?.group ?? null) }));
  const folded = groups.filter((g) => g.group && isFolded(g.group, entries, folds, room));
  const open = groups.filter((g) => !folded.includes(g));
  const authored = (group: NextGroup) =>
    by === "repository" || (by === "next" && (group === "review" || group === "others" || group === "deps"));
  const cells = (entry: NextPull): ReactNode[] => {
    const { pull, group, reason } = entry;
    const next = step(entry);
    return [
      // In a group of one person's, saying so on every row is noise.
      authored(group) ? <Author key="author" pull={pull} /> : undefined,
      // An update that passed, and is new to you, has nothing to say but where it goes.
      group === "deps" && !reason ? (
        pull.repository
      ) : (
        <Why
          key="why"
          reason={reason}
          quiet={folding(group) && group !== "deps"}
          viewed={group === "review" || group === "deps" ? pull.viewed : undefined}
        />
      ),
      pull.repository,
      // The next step spans both columns of what Claude read (pull-list.css).
      next ? (
        <span key="step" className="kd-pull-step">
          {next}
        </span>
      ) : (
        <ToRead key="to-read" pull={pull} />
      ),
      next ? null : <Found key="found" read={pull.firstRead} />,
      <Build key="build" checks={pull.checks} />,
      <Votes key="votes" pull={pull} />,
      <Comments key="comments" comments={pull.comments} />,
      ageOf(Math.max(0, now - Date.parse(pull.created))),
    ];
  };
  const batch = room.mixed ? [] : together(entries);
  const row = (entry: NextPull) => {
    const p = entry.pull;
    const key = keyOf(p);
    return (
      <ListRow
        key={key}
        icon={entry.on && key !== opened ? <Elbow /> : opened !== undefined && <Chevron open={key === opened} />}
        title={p.title}
        marked={words.length > 0 && <Marked runs={markedRuns(p.title, words)} />}
        number={`!${p.id}`}
        picked={key === picked}
        onFocus={() => onPick(key)}
        onOpen={() => (room.beside ? onReview(p) : onOpen(key))}
        onPick={room.beside ? () => onPick(key) : undefined}
        columns={columns}
        cells={cells(entry)}
        {...(opened === undefined ? {} : { body: key === opened ? body(entry) : null })}
        menu={{
          top: {
            kind: "header",
            ring: MENU_RINGS[entry.group],
            name: p.title,
            folder: `${p.repository} !${p.id}`,
          },
          groups: menu(entry),
        }}
      />
    );
  };
  return (
    <>
      <div className="kd-pull-top" role={words.length > 0 ? "status" : undefined}>
        {lead.done && <EmptyPicture scene="calm" />}
        <div>
          <h2 className="kd-pull-lead">{lead.lead}</h2>
          <p className="kd-pulls-note">{lead.sub}</p>
        </div>
      </div>
      {children}
      <GroupedList columns={columns}>
        {open.map(({ key, group, title, rows }, at) => (
          <ListGroup
            key={key}
            title={title}
            count={rows.length}
            note={toRead(rows.filter((e) => e.group === "review").map((e) => e.pull))}
            heads={at === 0 ? columns : null}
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
          <ListFolds>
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
