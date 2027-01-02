// History's list (board V-History): its rows on shared columns, in groups by day, or by plan under Plans.

import type { ProviderId } from "@moonvane/core/protocol";
import { Check, MessageSquare, PanelTop } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useDeferredValue } from "react";
import type { Place } from "../../shared/place.js";
import type { MenuAction, MenuTop } from "../../ui/components/Menu.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { ageOf } from "../clock.js";
import { markedRuns } from "../find/marked-runs.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { ProviderBadge } from "../parts/provider-badge.js";
import { folderName } from "../window/sessions.js";
import type { HistoryRow } from "./HistoryView.js";
import { placeOf, rowKey } from "./place.js";
import { planGroup, planLine } from "./plans.js";

/** Their names aren't written over them: each says what it is. */
const COLUMNS: readonly Column[] = [
  { name: "What", width: "minmax(0, 200px)", narrow: "minmax(0, 176px)", ultra: "minmax(0, 320px)", quiet: true },
  { name: "Age", width: "40px", numeric: true, quiet: true },
];

/** What a row says on the list's columns. */
export interface Line {
  icon: ReactNode;
  title: string;
  /** Right after the title: the folder, or a plan's file. */
  number: string;
  cells: readonly ReactNode[];
}

/** When a row's session ran, its screen was shown or its decision was made, in ms. */
export const rowTime = ({ session, screen, decision }: HistoryRow) => (screen ?? decision)?.at ?? session.lastModified;

/** A screen's name as History shows it: its file name without `.html`. */
const screenName = (file: string) => file.replace(/\.html$/i, "");

const count = (n: number, one: string) => (n === 0 ? [] : [`${n} ${one}${n === 1 ? "" : "s"}`]);

/** On a session whose worktree is still there with nobody in it. */
const KeptMark = ({ why }: { why: string }) => (
  <span className="kd-history-kept" title={why}>
    Worktree kept
  </span>
);

/** Where a row's session ran, without the name of the one place that shows (`only`). */
function whereOf(name: string, only: Place | null): string {
  // One that shares its name with another place is picked as `owner/name`.
  const place = only?.name.split("/").at(-1);
  if (name === place) return "";
  return place !== undefined && name.startsWith(`${place} @ `) ? name.slice(place.length + 3) : name;
}

function whatCellOf(
  session: HistoryRow["session"],
  snippet: ReactNode | undefined,
  kept: string | undefined,
  defaultProvider: ProviderId,
): ReactNode {
  const left = [...count(session.screens, "surface"), ...count(session.decisions, "decision")].join(" · ");
  const what = snippet ?? (kept === undefined ? left || undefined : <KeptMark why={kept} />);
  const badge =
    session.provider !== undefined && session.provider !== defaultProvider ? (
      <ProviderBadge provider={session.provider} />
    ) : undefined;
  if (!badge) return what;
  if (!what) return badge;
  return (
    <span className="kd-history-what">
      {badge}
      <span>{what}</span>
    </span>
  );
}

function lineOf(
  row: HistoryRow,
  now: number,
  only: Place | null,
  kept: string | undefined,
  defaultProvider: ProviderId,
): Line {
  const { session, snippet, screen, decision, plan } = row;
  if (plan) return planLine(plan, session, now);
  const age = ageOf(Math.max(0, now - rowTime(row)));
  if (screen)
    return {
      icon: <PanelTop />,
      title: screenName(screen.file),
      number: whereOf(folderName(session.cwd), only),
      cells: [session.title, age],
    };
  if (decision)
    return {
      icon: <Check />,
      title: decision.status === "active" ? decision.topic : `${decision.topic} (${decision.status})`,
      number: whereOf(folderName(session.repository), only),
      cells: [decision.picked.length > 0 ? `Picked ${decision.picked.join(", ")}` : session.title, age],
    };
  return {
    icon: session.review ? <PullIcon /> : <MessageSquare />,
    title: session.title,
    number: whereOf(session.review ? session.review.where : folderName(session.cwd), only),
    cells: [whatCellOf(session, snippet, kept, defaultProvider), age],
  };
}

const DAYS = ["Today", "Yesterday", "Past week", "Earlier"] as const;

/** The day a row stands under, counted in days of your own clock. */
function dayOf(at: number, now: number): (typeof DAYS)[number] {
  const back = (days: number) => {
    const day = new Date(now);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() - days).getTime();
  };
  if (at >= back(0)) return "Today";
  if (at >= back(1)) return "Yesterday";
  return at >= back(7) ? "Past week" : "Earlier";
}

/** `rows`, newest first, in groups in the order they come: by plan for a plan's rows, else by day. */
export function groupRows(rows: readonly HistoryRow[], now: number) {
  const groups: { key: string; title: string; rows: HistoryRow[] }[] = [];
  for (const row of rows) {
    const day = dayOf(rowTime(row), now);
    const { key, title } = row.plan ? planGroup(row.plan) : { key: day, title: day };
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, title, rows: [row] });
  }
  return groups;
}

/** What a row's menu starts with: the session it acts on, but for a plan or a handoff what the row says. */
const menuTop = ({ session, plan }: HistoryRow, title: string): MenuTop =>
  plan && (plan.handoff || !plan.phase)
    ? { kind: "none", label: title }
    : { kind: "header", ring: "idle", name: session.title, folder: placeOf(session) };

/** More rows than a window has room for. */
const IN_SIGHT = 60;

export function HistoryList(props: {
  list: RefObject<HTMLDivElement | null>;
  rows: readonly HistoryRow[];
  /** The row the preview shows. */
  shown: HistoryRow | undefined;
  /** Whether that row can take the focus yet. */
  settled: boolean;
  query: string;
  now: number;
  /** The one place whose rows these are, which then don't name it; null for every place. */
  only: Place | null;
  /** Why a session's worktree is still there, by its id; null until that is read. */
  kept: Readonly<Record<string, string>> | null;
  /** The session that is being reopened, whose rows say so. */
  opening: string | null;
  /** The user's default provider from Settings; rows matching it show no provider pill. */
  defaultProvider?: ProviderId;
  onPick: (row: HistoryRow) => void;
  onOpen: (row: HistoryRow) => void;
  onKeyDown: (e: KeyboardEvent, row: HistoryRow) => void;
  menuOf: (row: HistoryRow) => MenuAction[][];
}) {
  const {
    list,
    rows,
    shown,
    settled,
    query,
    now,
    only,
    kept,
    opening,
    defaultProvider = "claude",
    onPick,
    onOpen,
    onKeyDown,
    menuOf,
  } = props;
  // The rows under those in sight come once these show; the picked one takes the focus as History opens.
  const all = useDeferredValue(true, false);
  const until = all ? rows.length : Math.max(IN_SIGHT, shown ? rows.indexOf(shown) + 1 : 0);
  const first = new Set(rows.slice(0, until));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const drawn = (row: HistoryRow) => {
    const { icon, title, number, cells } = lineOf(row, now, only, kept?.[row.session.sessionId], defaultProvider);
    return (
      <ListRow
        key={rowKey(row)}
        icon={icon}
        title={title}
        marked={
          words.length > 0 && markedRuns(title, words).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text))
        }
        number={number}
        picked={settled && row === shown}
        onFocus={() => onPick(row)}
        onPick={() => onPick(row)}
        onOpen={() => onOpen(row)}
        onKeyDown={(e) => onKeyDown(e, row)}
        columns={COLUMNS}
        cells={opening === row.session.sessionId ? ["Opening…", cells[1]] : cells}
        menu={{ top: menuTop(row, title), groups: menuOf(row) }}
      />
    );
  };
  return (
    <div ref={list} className="kd-history-list">
      <GroupedList columns={COLUMNS}>
        {groupRows(rows, now).map((g) => (
          <ListGroup key={g.key} title={g.title} count={g.rows.length}>
            {g.rows.filter((row) => first.has(row)).map(drawn)}
          </ListGroup>
        ))}
      </GroupedList>
    </div>
  );
}
