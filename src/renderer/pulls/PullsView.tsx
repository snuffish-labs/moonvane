import type {
  Answer,
  Definitions,
  Inbox,
  InboxGroup,
  InboxPull,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
  ReadSignals,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, typing } from "../keys.js";
import { stepTabs } from "../tabs.js";
import { ageOf } from "../window/sessions.js";
import { Avatar } from "./Avatar.js";
import type { Reviewing } from "./count.js";
import { readOpened, writeOpened } from "./opened.js";
import { PullReview } from "./PullReview.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

const mac = navigator.userAgent.includes("Macintosh");

/** The inbox's groups, in the order they show, with their headings. */
const GROUPS: { group: InboxGroup; title: string }[] = [
  { group: "waiting", title: "Waiting on you" },
  { group: "updated", title: "Updated since your review" },
  { group: "reviewed", title: "You reviewed" },
  { group: "yours", title: "Yours" },
];

/**
 * The inbox's filter tabs (board V-PRs): pull requests others asked you to review, yours, or every one. `counts` is
 * what the tab's number counts; Assigned to me still lists Yours below the others, as README's inbox has it.
 */
const FILTERS = [
  { value: "assigned", label: "Assigned to me", counts: (p: InboxPull) => p.group !== "yours", fits: () => true },
  {
    value: "mine",
    label: "Mine",
    counts: (p: InboxPull) => p.group === "yours",
    fits: (p: InboxPull) => p.group === "yours",
  },
  // The board counts only the narrower tabs.
  { value: "all", label: "All active", counts: null, fits: () => true },
] as const;
type PullFilter = (typeof FILTERS)[number]["value"];

/** A group's own tag on its rows, beside the title. */
const GROUP_TAGS: Partial<Record<InboxGroup, string>> = { updated: "updated since your review" };

/** A vote in Azure DevOps's own words. */
const VOTES: Record<number, string> = {
  10: "Approved",
  5: "Approved with suggestions",
  0: "No vote yet",
  [-5]: "Waiting for author",
  [-10]: "Rejected",
};

/** A build's outcome as a row's tag; none for a branch with no build policy. */
const BUILDS = {
  passed: "✓ build",
  failed: "✕ build",
  running: "build running",
  none: null,
} as const;

function BuildTag({ checks }: { checks: InboxPull["checks"] }) {
  if ("error" in checks) return null;
  const tag = BUILDS[checks.build];
  return (
    tag && (
      <span className="kd-pulls-tag" data-build={checks.build}>
        {tag}
      </span>
    )
  );
}

/** A policy's mark in the preview's checklist, as on the board: a ticked ring once it passes, an empty one until. */
const POLICY_RINGS = { passed: "done", running: "idle", failed: "idle" } as const;

/** The preview's policies: each one that applies and where it stands, or why Azure DevOps wouldn't say. */
function Checks({ checks }: { checks: InboxPull["checks"] }) {
  if ("error" in checks) return <p className="kd-pulls-error">Couldn't read the checks: {checks.error}</p>;
  if (checks.list.length === 0) return <p className="kd-pulls-note">No branch policies apply.</p>;
  return (
    <ul className="kd-pulls-policies">
      {checks.list.map((p, i) => (
        // One evaluation per policy; two policies may share a name, so the order keeps them apart.
        // biome-ignore lint/suspicious/noArrayIndexKey: the list is one sync's answer and is never reordered.
        <li key={i} data-state={p.state}>
          <StatusRing state={POLICY_RINGS[p.state]} size={12} />
          {p.name}
          {!p.blocking && <span className="kd-pulls-note"> · optional</span>}
        </li>
      ))}
    </ul>
  );
}

/** Pull request ids repeat across organizations, so a key names both. */
const keyOf = (p: InboxPull) => `${p.organization}/${p.id}`;

const ageSince = (iso: string, now: number) => ageOf(Math.max(0, now - Date.parse(iso)));

/** "synced just now" under a minute (ageOf's "now"), else "synced 5m ago". */
function syncedWhen(at: string, now: number): string {
  const age = ageSince(at, now);
  return age === "now" ? "synced just now" : `synced ${age} ago`;
}

/** The ring a row's menu header wears: waiting on you, or not. */
const MENU_RINGS: Record<InboxGroup, RingState> = {
  waiting: "waiting",
  updated: "waiting",
  reviewed: "done",
  yours: "idle",
};

/** The group of board B1 for a row: what the preview's primary button and its Start review beside it do. */
function rowMenu(pull: InboxPull, picked: boolean, act: { onReview: () => void; onSelfReview: () => void }) {
  // Enter starts the review of the picked row only; a right-click doesn't pick.
  const first: MenuAction = {
    label: opensAuthorView(pull) ? "Work through comments" : "Start review",
    ...(picked ? { keys: "↵" } : {}),
    onSelect: act.onReview,
  };
  return [[first, ...(opensAuthorView(pull) ? [{ label: "Start review", onSelect: act.onSelfReview }] : [])]];
}

function Row(props: {
  pull: InboxPull;
  now: number;
  picked: boolean;
  /** Waiting on you and not opened here yet. */
  fresh: boolean;
  /** J/K landed on the row: preview it, without marking it opened. */
  onFocus: () => void;
  onPick: () => void;
  onReview: () => void;
  onSelfReview: () => void;
}) {
  const { pull, now, picked, fresh, onFocus, onPick, onReview, onSelfReview } = props;
  // Enter on the picked row starts its review, as the preview's Start review ↵ says.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !picked || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    onReview();
  };
  const tag = GROUP_TAGS[pull.group];
  // Focus picks the row, so J/K previews as it moves; only the picked row is in the Tab order, so Tab goes straight
  // to the preview's link instead of picking every row on the way. The pointer never picks.
  return (
    <li>
      <ContextMenu
        className="kd-pulls-menu"
        top={{
          kind: "header",
          ring: MENU_RINGS[pull.group],
          name: pull.title,
          folder: `${pull.repository} !${pull.id}`,
        }}
        groups={rowMenu(pull, picked, { onReview, onSelfReview })}
      >
        <button
          type="button"
          className="kd-pulls-row"
          aria-pressed={picked}
          tabIndex={picked ? 0 : -1}
          data-view-focus={picked || undefined}
          onFocus={onFocus}
          onClick={onPick}
          onKeyDown={onKeyDown}
        >
          <Avatar name={pull.author.name} avatar={pull.author.avatar} />
          <span className="kd-pulls-lines">
            <span className="kd-pulls-line">
              <span className="kd-pulls-id">!{pull.id}</span>
              <span className="kd-pulls-name">{pull.title}</span>
              {fresh && (
                <span className="kd-pulls-tag" data-new="">
                  new
                </span>
              )}
              {pull.draft && <span className="kd-pulls-tag">draft</span>}
              {tag && (
                <span className="kd-pulls-tag" data-group={pull.group}>
                  {tag}
                </span>
              )}
              <span className="kd-pulls-age">{ageSince(pull.created, now)}</span>
            </span>
            <span className="kd-pulls-line">
              <span className="kd-pulls-author">{pull.group === "yours" ? "You" : pull.author.name}</span>
              <span className="kd-pulls-meta">
                {pull.repository} · {pull.target} ← {pull.source}
              </span>
              {!("error" in pull.stats) && (
                <span className="kd-pulls-size">
                  +{pull.stats.added} −{pull.stats.removed} · {pull.stats.files}{" "}
                  {pull.stats.files === 1 ? "file" : "files"}
                </span>
              )}
              <BuildTag checks={pull.checks} />
            </span>
          </span>
        </button>
      </ContextMenu>
    </li>
  );
}

/** The first read's tags (board V-PRs): about how long a review takes, likely bugs, tests. */
function ReadTags({ signals }: { signals: ReadSignals }) {
  const { minutes, likelyBugs, testsAdded } = signals;
  return (
    <p className="kd-pulls-read-tags">
      <span className="kd-pulls-tag">~{minutes} min review</span>
      {likelyBugs > 0 && (
        <span className="kd-pulls-tag" data-tone="warning">
          {likelyBugs} likely {likelyBugs === 1 ? "bug" : "bugs"}
        </span>
      )}
      <span className="kd-pulls-tag" data-tone={testsAdded ? "success" : undefined}>
        {testsAdded ? "tests added" : "no tests added"}
      </span>
    </p>
  );
}

/** Claude's first read of this push (plan M3 F2/F3): where it is, or its summary and the order to read the files in. */
function FirstReadPart({ firstRead }: { firstRead: InboxPull["firstRead"] }) {
  if (!firstRead) return null;
  return (
    <section className="kd-pulls-read" aria-label="Claude's first read">
      <h3 className="kd-pulls-read-head">
        <span aria-hidden="true">✦</span> Claude's first read
      </h3>
      {firstRead.state === "queued" && <p className="kd-pulls-note">Claude reads this after the ones before it.</p>}
      {firstRead.state === "reading" && <p className="kd-pulls-note">Claude is reading this pull request.</p>}
      {firstRead.state === "failed" && (
        <p className="kd-pulls-error">Claude couldn't read this push: {firstRead.error}</p>
      )}
      {firstRead.state === "read" && (
        <>
          <p className="kd-pulls-summary">{firstRead.read.summary}</p>
          {firstRead.read.signals && <ReadTags signals={firstRead.read.signals} />}
          <ol className="kd-pulls-order" aria-label="Suggested order">
            {firstRead.read.order.map((o) => (
              <li key={o.path}>
                <span className="kd-pulls-order-path">{o.path}</span>
                <span className="kd-pulls-note">{o.why}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function Preview(props: { pull: InboxPull; now: number; onReview: () => void; onSelfReview: () => void }) {
  const { pull, now, onReview, onSelfReview } = props;
  return (
    <aside className="kd-pulls-preview" aria-label="Preview">
      <p className="kd-pulls-meta">
        !{pull.id} · {pull.repository}
      </p>
      <h2 className="kd-pulls-preview-title">{pull.title}</h2>
      <p className="kd-pulls-by">
        <Avatar name={pull.author.name} avatar={pull.author.avatar} />
        {pull.author.name} wants to merge into {pull.target} · {ageSince(pull.created, now)}
        {pull.draft && " · draft"}
      </p>
      <FirstReadPart firstRead={pull.firstRead} />
      <h3 className="kd-pulls-caps">Reviewers</h3>
      {pull.reviewers.length === 0 && <p className="kd-pulls-note">No reviewers yet.</p>}
      <ul className="kd-pulls-reviewers">
        {pull.reviewers.map((r) => (
          <li key={r.id} className="kd-pulls-reviewer">
            <Avatar name={r.name} avatar={r.avatar} />
            <span className="kd-pulls-reviewer-name">
              {r.name}
              {r.required && " (required)"}
            </span>
            <span className="kd-pulls-vote" data-vote={r.vote}>
              {VOTES[r.vote]}
            </span>
          </li>
        ))}
      </ul>
      <h3 className="kd-pulls-caps">Policies</h3>
      <Checks checks={pull.checks} />
      {"error" in pull.stats && <p className="kd-pulls-error">Couldn't count the changes: {pull.stats.error}</p>}
      <span className="kd-pulls-actions">
        <Button variant="primary" kbd="↵" onClick={onReview}>
          {opensAuthorView(pull) ? "Work through comments" : "Start review"}
        </Button>
        {opensAuthorView(pull) && (
          <Button variant="secondary" onClick={onSelfReview}>
            Start review
          </Button>
        )}
        <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
          Open in DevOps ↗
        </a>
      </span>
    </aside>
  );
}

/**
 * Whether ↵ opens your own pull request's author view: unless its threads were read and none is left to work through
 * (issue 586), when ↵ starts the review a teammate's pull request gets.
 */
function opensAuthorView(pull: InboxPull): boolean {
  return pull.group === "yours" && pull.toWorkThrough !== 0;
}

/** What asks for Claude's first read of the review's pull request: a sync reads a teammate's, the review your own. */
function readerOf(pull: InboxPull, yours: YoursActions): YoursActions["read"] | undefined {
  return pull.group === "yours" ? yours.read : undefined;
}

/** How a pull request opens: read as a reviewer does, or worked through as its author, on one thread or the first. */
export type OpenAt = { asReviewer: boolean; thread: number | null };

/** Where the pull requests come from: "contoso/web" when they share one project, else how many projects. */
export function sourceOf(pulls: InboxPull[]): string | null {
  const projects = [...new Set(pulls.map((p) => `${p.organization}/${p.project}`))];
  if (projects.length === 0) return null;
  return projects.length === 1 ? (projects[0] ?? null) : `${projects.length} projects`;
}

/** The pull request Review next opens: the first waiting on you, else the first updated since your review. */
export function nextToReview(pulls: InboxPull[]): InboxPull | undefined {
  return pulls.find((p) => p.group === "waiting") ?? pulls.find((p) => p.group === "updated");
}

/** "Azure DevOps · contoso/web · synced 2m ago", as the head's right side says it. */
function SyncLine({ inbox, now }: { inbox: Extract<Inbox, { state: "synced" }>; now: number }) {
  const source = sourceOf(inbox.pulls);
  return (
    <p className="kd-pulls-sync">
      Azure DevOps{source && ` · ${source}`} · {syncedWhen(inbox.at, now)}
    </p>
  );
}

/** An error as a banner at the top of the view (board F-States): what broke, then what still works and why. */
export function Banner({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="kd-pulls-banner" role="alert">
      <span className="kd-pulls-banner-dot" aria-hidden="true" />
      <p className="kd-pulls-banner-text">
        <strong>{title}</strong>
        <span>{children}</span>
      </p>
      {action && <span className="kd-pulls-banner-action">{action}</span>}
    </div>
  );
}

const isSignInError = (error: string) => /refused the sign-in|has no sign-in MoonVane can use/i.test(error);

function FailedBanner({ inbox, onSignIn }: { inbox: Extract<Inbox, { state: "failed" }>; onSignIn: () => void }) {
  if (inbox.signInRefused || isSignInError(inbox.error)) {
    return (
      <Banner
        title="Azure DevOps sign-in expired or was refused"
        action={
          <Button variant="secondary" onClick={onSignIn}>
            Sign in again
          </Button>
        }
      >
        Your sessions still work. Sign in again in Settings to sync pull requests. {inbox.error}
      </Banner>
    );
  }
  return (
    <Banner title="Couldn't read your pull requests from Azure DevOps">
      Your sessions still work, and the inbox tries again at the next sync. The error: {inbox.error}
    </Banner>
  );
}

/** Why the latest sync failed while the list is the last good one, and organizations it couldn't read. */
function SyncErrors({ inbox, onSignIn }: { inbox: Extract<Inbox, { state: "synced" }>; onSignIn: () => void }) {
  const signInCta = (
    <Button variant="secondary" onClick={onSignIn}>
      Sign in again
    </Button>
  );
  return (
    <>
      {inbox.error &&
        (inbox.signInRefused || isSignInError(inbox.error) ? (
          <Banner title="Azure DevOps sign-in expired or was refused" action={signInCta}>
            This is the list from the sync before, and your drafts are kept. Sign in again in Settings to resume
            syncing. {inbox.error}
          </Banner>
        ) : (
          <Banner title="The latest sync failed">
            This is the list from the sync before, and your drafts are kept. Azure DevOps said: {inbox.error}
          </Banner>
        ))}
      {inbox.failures.map((f) => (
        <Banner
          key={f.organization}
          title={`Couldn't read ${f.organization}`}
          {...(isSignInError(f.error) ? { action: signInCta } : {})}
        >
          Pull requests from your other organizations still show. Azure DevOps said: {f.error}
        </Banner>
      ))}
    </>
  );
}

/** The view's head (board V-PRs): the title, the filter tabs with counts, where the list comes from, Review next. */
function Head(props: {
  inbox: Inbox;
  all: InboxPull[];
  now: number;
  filter: PullFilter;
  onFilter: (filter: PullFilter) => void;
  next: InboxPull | undefined;
  onReview: (pull: InboxPull) => void;
}) {
  const { inbox, all, now, filter, onFilter, next, onReview } = props;
  return (
    <header className="kd-pulls-head">
      <h1 className="kd-pulls-title">Pull requests</h1>
      {inbox.state === "synced" && (
        <RadioGroup
          className="kd-segmented"
          aria-label="Show"
          value={filter}
          onValueChange={(v) => onFilter(FILTERS.find((f) => f.value === v)?.value ?? "assigned")}
        >
          {FILTERS.map((f) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={f.value} className="kd-segment">
              <Radio value={f.value} className="kd-sr-only" />
              {f.counts ? `${f.label} · ${all.filter(f.counts).length}` : f.label}
            </label>
          ))}
        </RadioGroup>
      )}
      {inbox.state === "synced" && <Kbd keys="⇥" />}
      {inbox.state === "synced" && <SyncLine inbox={inbox} now={now} />}
      {next && (
        <Button variant="primary" onClick={() => onReview(next)}>
          Review next
        </Button>
      )}
    </header>
  );
}

/**
 * The pull request inbox (⇧⌘P, plan M3 R3): teammates' Azure DevOps pull requests you review, and your own, by what
 * they want from you, with the picked one's reviewers beside the list.
 */
export function PullsView({
  inbox,
  now,
  onSignIn,
  diff,
  iterations,
  pushRead,
  ask,
  lines,
  definitions,
  readAgain,
  threads,
  post,
  yours,
  startReview,
  row = null,
  open: request,
  onOpened,
  onReviewing,
  wrap = false,
}: {
  inbox: Inbox;
  now: number;
  /** Opens Settings, where Accounts signs in. */
  onSignIn: () => void;
  /** The bridge's `moonvane.pulls.diff`, `lines`, `threads` and `post`, for Start review. */
  diff: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range?: PushRange) => Promise<FileDiff[]>;
  iterations: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullIteration[]>;
  pushRead: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range: PushRange) => Promise<PushRead>;
  ask: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    question: string,
    history: { question: string; answer: string }[],
  ) => Promise<Answer>;
  lines: (blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.pulls.readAgain`, for a first read that failed. */
  readAgain?: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;
  /** The bridge's `moonvane.pulls.definitions`, for the review's peek. */
  definitions?: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    name: string,
    path: string,
  ) => Promise<Definitions>;
  threads: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullThread[]>;
  /** What the author view of your own pull request does (plan M6). */
  yours: YoursActions;
  /**
   * Shows a pull request's session, starting it if it has none: a teammate's review (RS2), or your own at `at` (RS5).
   * False when Claude may not read its code, or the session couldn't start: the pull request opens in this view, as it
   * does without this.
   */
  startReview?: (pull: InboxPull, at: OpenAt) => Promise<boolean>;
  /** The row to pick as the view opens, by key: the pull request whose review Esc came back from. */
  row?: string | null;
  /**
   * A pull request to open from elsewhere, by key: Needs you's (YP8) in the author view on one thread, the palette's
   * (no thread) as ↵ on its row opens it. Null when none is asked.
   */
  open: { key: string; thread: number | null } | null;
  /** The asked pull request is open (or gone), so the request can be dropped. */
  onOpened: () => void;
  /** The teammate's pull request open in the review, for the window's breadcrumb and status bar. */
  onReviewing: (r: Reviewing | null) => void;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: PostVote,
  ) => Promise<PostOutcome>;
  /** Settings › Vim's Wrap at the ends, for the review's motions. */
  wrap?: boolean;
}) {
  // The row the preview shows: the one last picked, else the first.
  const [picked, setPicked] = useState(row);
  // The pull request whose changes are open, by key, so a sync's new copy of it keeps the review open.
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Your own pull request opens in the author view, unless you chose to read it as a reviewer does.
  const [asReviewer, setAsReviewer] = useState(false);
  const [filter, setFilter] = useState<PullFilter>("assigned");
  const [opened, setOpened] = useState(readOpened);
  const all =
    inbox.state === "synced" ? GROUPS.flatMap(({ group }) => inbox.pulls.filter((p) => p.group === group)) : [];
  const fits = FILTERS.find((f) => f.value === filter)?.fits ?? (() => true);
  const pulls = all.filter(fits);
  const shown = pulls.find((p) => keyOf(p) === picked) ?? pulls[0];
  const reviewed = all.find((p) => keyOf(p) === reviewing);
  const next = nextToReview(all);
  const open = (p: InboxPull) => {
    setPicked(keyOf(p));
    if (opened.has(keyOf(p))) return;
    const next = new Set(opened).add(keyOf(p));
    setOpened(next);
    writeOpened(next, all.map(keyOf));
  };
  const show = (p: InboxPull, at: OpenAt) => {
    open(p);
    const here = () => {
      setReviewing(keyOf(p));
      setAsReviewer(at.asReviewer);
      setStartAt(at.thread);
    };
    if (!startReview) return here();
    void startReview(p, at).then((inSession) => inSession || here());
  };
  const review = (p: InboxPull) => show(p, { asReviewer: !opensAuthorView(p), thread: null });
  const selfReview = (p: InboxPull) => show(p, { asReviewer: true, thread: null });
  // Needs you or the palette asked for a pull request: open it, once. Needs you's opens the author view on its thread;
  // the palette's opens as ↵ on its row does, and no longer counts as new.
  const [startAt, setStartAt] = useState<number | null>(null);
  const asked = useRef(show);
  asked.current = show;
  useEffect(() => {
    if (request === null) return;
    const p = inbox.state === "synced" ? inbox.pulls.find((x) => keyOf(x) === request.key) : undefined;
    if (p) asked.current(p, { asReviewer: request.thread === null && !opensAuthorView(p), thread: request.thread });
    else {
      // Not synced yet: it opens here once a sync brings it.
      setPicked(request.key);
      setReviewing(request.key);
      setAsReviewer(false);
      setStartAt(request.thread);
    }
    onOpened();
  }, [request, onOpened, inbox]);
  // A sync that drops the pull request (merged, abandoned) ends its review for good: the inbox shows again.
  useEffect(() => {
    if (reviewing !== null && !reviewed) setReviewing(null);
  }, [reviewing, reviewed]);
  // ⇥ and ⇧⇥ step the filter tabs. The focused row may not fit the new tab, so focus goes to the picked row, or to the
  // view while the tab lists none, where the next ⇥ still reaches it.
  const view = useRef<HTMLElement>(null);
  const [stepped, setStepped] = useState(0);
  useEffect(() => {
    if (stepped === 0) return;
    (view.current?.querySelector<HTMLElement>("[data-view-focus]") ?? view.current)?.focus({ preventScroll: true });
  }, [stepped]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (inbox.state !== "synced" || typing(e.target)) return;
    const values = FILTERS.map((f) => f.value);
    if (stepTabs(e, values, filter, setFilter)) setStepped((n) => n + 1);
  };
  // Leaving a review unmounts what had focus, and the window refocuses only when the view changes: put focus back on
  // the picked row, so J/K work again, unless the user already moved it somewhere.
  const list = useRef<HTMLDivElement>(null);
  const wasReviewing = useRef(false);
  useEffect(() => {
    const back = wasReviewing.current && reviewing === null;
    wasReviewing.current = reviewing !== null;
    const idle = document.activeElement === null || document.activeElement === document.body;
    if (back && idle) list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [reviewing]);
  if (reviewed?.group === "yours" && !asReviewer)
    return (
      <YourPull
        pull={reviewed}
        threads={threads}
        actions={yours}
        diff={diff}
        lines={lines}
        start={startAt}
        onBack={() => {
          setReviewing(null);
          setStartAt(null);
        }}
      />
    );
  if (reviewed)
    return (
      <PullReview
        pull={reviewed}
        now={now}
        syncedAt={inbox.state === "synced" ? inbox.at : ""}
        diff={diff}
        iterations={iterations}
        pushRead={pushRead}
        ask={ask}
        lines={lines}
        definitions={definitions}
        readAgain={readAgain}
        threads={threads}
        post={post}
        onReviewing={onReviewing}
        readYours={readerOf(reviewed, yours)}
        onBack={() => setReviewing(null)}
        wrap={wrap}
      />
    );
  return (
    <section ref={view} className="kd-pulls" aria-label="Pull requests" tabIndex={-1} onKeyDown={onKeyDown}>
      <Head inbox={inbox} all={all} now={now} filter={filter} onFilter={setFilter} next={next} onReview={review} />
      <div ref={list} className="kd-pulls-main" data-nav-list=".kd-pulls-row">
        {inbox.state === "signed-out" && (
          <EmptyState
            scene="signed-out"
            line="Sign in to Azure DevOps to see the pull requests you review and your own."
          >
            <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => onSignIn()}>
              Open Settings
            </Button>
          </EmptyState>
        )}
        {inbox.state === "syncing" && <p className="kd-pulls-note">Reading your pull requests from Azure DevOps…</p>}
        {inbox.state === "failed" && <FailedBanner inbox={inbox} onSignIn={onSignIn} />}
        {inbox.state === "synced" && <SyncErrors inbox={inbox} onSignIn={onSignIn} />}
        {inbox.state === "synced" && all.length === 0 && (
          <EmptyState
            scene="pulls"
            line="No pull request waits on you, and you have none open. New ones show here as Azure DevOps syncs."
          />
        )}
        {all.length > 0 && pulls.length === 0 && <p className="kd-pulls-note">None here. All active shows them all.</p>}
        {GROUPS.map(({ group, title }) => {
          const rows = pulls.filter((p) => p.group === group);
          if (rows.length === 0) return null;
          return (
            <section key={group} className="kd-pulls-group" aria-label={title}>
              <h2 className="kd-pulls-caps">{title}</h2>
              <ul className="kd-pulls-list">
                {rows.map((p) => (
                  <Row
                    key={keyOf(p)}
                    pull={p}
                    now={now}
                    picked={p === shown}
                    fresh={p.group === "waiting" && !opened.has(keyOf(p))}
                    onFocus={() => setPicked(keyOf(p))}
                    onPick={() => open(p)}
                    onReview={() => review(p)}
                    onSelfReview={() => selfReview(p)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {shown && (
        <Preview pull={shown} now={now} onReview={() => review(shown)} onSelfReview={() => selfReview(shown)} />
      )}
    </section>
  );
}
