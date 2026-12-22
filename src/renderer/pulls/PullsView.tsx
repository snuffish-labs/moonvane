import type {
  Definitions,
  Inbox,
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
import type { MenuAction } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, typing } from "../keys.js";
import { stepTabs } from "../tabs.js";
import { ageOf } from "../window/sessions.js";
import { Avatar } from "./Avatar.js";
import type { Reviewing } from "./count.js";
import { byNext, type NextGroup, type NextPull } from "./next.js";
import { canFold, type Folds, foldKey, keyOf, type Line, linesOf, PullList, unfolded } from "./PullList.js";
import { PullReview } from "./PullReview.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

const mac = navigator.userAgent.includes("Macintosh");

/** The list's tabs (board PL-list): every pull request, those to review now, or your own. */
const TABS = [
  { value: "everything", label: "Everything", none: "", fits: () => true },
  {
    value: "review",
    label: "To review",
    none: "Nothing waits for your review.",
    fits: (e: NextPull) => e.group === "review",
  },
  {
    value: "yours",
    label: "Yours",
    none: "You have no pull request open.",
    fits: (e: NextPull) => e.pull.group === "yours",
  },
] as const;
type PullTab = (typeof TABS)[number]["value"];

/** The keys the list answers to, at its foot. */
const FOOT: readonly [keys: readonly string[], what: string][] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, fold a group"],
  [["↵"], "review"],
  [["N"], "next to review"],
  [["⇥"], "switch list"],
];

/** A vote in Azure DevOps's own words. */
const VOTES: Record<number, string> = {
  10: "Approved",
  5: "Approved with suggestions",
  0: "No vote yet",
  [-5]: "Waiting for author",
  [-10]: "Rejected",
};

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

const ageSince = (iso: string, now: number) => ageOf(Math.max(0, now - Date.parse(iso)));

/** "synced just now" under a minute (ageOf's "now"), else "synced 5m ago". */
function syncedWhen(at: string, now: number): string {
  const age = ageSince(at, now);
  return age === "now" ? "synced just now" : `synced ${age} ago`;
}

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

function Preview(props: {
  pull: InboxPull;
  now: number;
  /** Its row is the picked line, so ↵ is its review; on a folded group ↵ opens that. */
  picked: boolean;
  onReview: () => void;
  onSelfReview: () => void;
}) {
  const { pull, now, picked, onReview, onSelfReview } = props;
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
        <Button variant="primary" {...(picked ? { kbd: "↵" } : {})} onClick={onReview}>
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

/** The view's head (board PL-list): the title, the tabs with how many each lists, and where the list comes from. */
function Head(props: { inbox: Inbox; entries: NextPull[]; now: number; tab: PullTab; onTab: (tab: PullTab) => void }) {
  const { inbox, entries, now, tab, onTab } = props;
  return (
    <header className="kd-pulls-head">
      <h1 className="kd-pulls-title">Pull requests</h1>
      {inbox.state === "synced" && (
        <>
          <RadioGroup
            className="kd-segmented"
            aria-label="Show"
            value={tab}
            onValueChange={(v) => onTab(TABS.find((t) => t.value === v)?.value ?? "everything")}
          >
            {TABS.map((t) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={t.value} className="kd-segment">
                <Radio value={t.value} className="kd-sr-only" />
                {t.value === "everything" ? t.label : `${t.label}, ${entries.filter(t.fits).length}`}
              </label>
            ))}
          </RadioGroup>
          <SyncLine inbox={inbox} now={now} />
        </>
      )}
    </header>
  );
}

function Foot() {
  return (
    <footer className="kd-pulls-foot">
      {FOOT.map(([keys, what]) => (
        <span key={what}>
          {keys.map((k) => (
            <Kbd key={k} keys={k} />
          ))}
          {what}
        </span>
      ))}
    </footer>
  );
}

/** What stands over the list, or in its place: signed out, still reading, a sync that failed, no pull request. */
function SyncState({ inbox, onSignIn }: { inbox: Inbox; onSignIn: () => void }) {
  switch (inbox.state) {
    case "signed-out":
      return (
        <EmptyState scene="signed-out" line="Sign in to Azure DevOps to see the pull requests you review and your own.">
          <Button variant="secondary" kbd={modKey(mac, ",")} onClick={() => onSignIn()}>
            Open Settings
          </Button>
        </EmptyState>
      );
    case "syncing":
      return <p className="kd-pulls-note">Reading your pull requests from Azure DevOps…</p>;
    case "failed":
      return <FailedBanner inbox={inbox} onSignIn={onSignIn} />;
    case "synced":
      return (
        <>
          <SyncErrors inbox={inbox} onSignIn={onSignIn} />
          {inbox.pulls.length === 0 && (
            <EmptyState
              scene="pulls"
              line="No pull request waits on you, and you have none open. New ones show here as Azure DevOps syncs."
            />
          )}
        </>
      );
  }
}

/** What a key does in the list on the line `at`, or null when it isn't the list's. */
function listKey(e: KeyboardEvent, at: Line | undefined, only: boolean): "review" | "open" | "fold" | "next" | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  if (e.key === "n") return "next";
  if (!at) return null;
  if (e.key === "l") return at.pull ? null : "open";
  if (e.key === "h") return at.pull && canFold(at.group, only) ? "fold" : null;
  // A click on a row previews it, so ↵ can't be the click that a button makes of it.
  const onRow = e.target instanceof Element && e.target.closest(".kd-list-title") !== null;
  return e.key === "Enter" && onRow && at.pull ? "review" : null;
}

/**
 * The pull request inbox (⇧⌘P, plan M3 R3): teammates' Azure DevOps pull requests you review, and your own, by what
 * to do next (plan PL2), with the picked one's reviewers beside the list.
 */
export function PullsView({
  inbox,
  now,
  onSignIn,
  diff,
  iterations,
  pushRead,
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
  const [tab, setTab] = useState<PullTab>("everything");
  const entries = inbox.state === "synced" ? byNext(inbox.pulls, now) : [];
  const [folded, setFolds] = useState<Folds>({});
  const shownTab = TABS.find((t) => t.value === tab) ?? TABS[0];
  const listed = entries.filter(shownTab.fits);
  const only = tab !== "everything";
  // A group that holds the picked pull request stays open, also when a sync moves it there or makes the list long.
  const folds = { ...unfolded(entries, picked), ...folded };
  const pick = (key: string) => {
    setPicked(key);
    setFolds({ ...folds, ...unfolded(entries, key) });
  };
  const rows = linesOf(listed, folds, only);
  // A sync can take the picked line away or fold it in: then the first line is the one.
  const at = rows.find((l) => l.key === picked) ?? rows[0];
  const shown = at?.pull ?? listed[0]?.pull;
  const reviewed = entries.find((e) => keyOf(e.pull) === reviewing)?.pull;
  const show = (p: InboxPull, at: OpenAt) => {
    pick(keyOf(p));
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
  // the palette's opens as ↵ on its row does.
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
  // ⇥ and ⇧⇥ step the tabs, L and H open and fold a group, N goes on to the next to review. Each can draw the focused
  // line anew, so focus goes to the picked one, or to the view while the tab lists none, where the next ⇥ still
  // reaches it.
  const view = useRef<HTMLElement>(null);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (moved === 0) return;
    (view.current?.querySelector<HTMLElement>("[data-view-focus]") ?? view.current)?.focus();
  }, [moved]);
  const goTo = (key: string) => {
    pick(key);
    setMoved((n) => n + 1);
  };
  const fold = (group: NextGroup, folded: boolean) => {
    const first = listed.find((e) => e.group === group)?.pull;
    goTo(folded || !first ? foldKey(group) : keyOf(first));
    setFolds({ ...folds, [group]: folded });
  };
  const toNext = () => {
    const keys = entries.filter((e) => e.group === "review").map((e) => keyOf(e.pull));
    // From another line it is the first.
    const next = keys[(keys.indexOf(at?.key ?? "") + 1) % keys.length];
    if (next === undefined) return;
    if (tab === "yours") setTab("everything");
    goTo(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (inbox.state !== "synced" || typing(e.target)) return;
    const values = TABS.map((t) => t.value);
    if (stepTabs(e, values, tab, setTab)) return setMoved((n) => n + 1);
    const act = listKey(e, at, only);
    if (!act) return;
    e.preventDefault();
    if (act === "next" || !at) return toNext();
    if (act === "review") return at.pull && review(at.pull);
    fold(at.group, act === "fold");
  };
  // Leaving a review unmounts what had focus, and the window refocuses only when the view changes: put focus back on
  // the picked row, so J/K work again, unless the user already moved it somewhere.
  const list = useRef<HTMLDivElement>(null);
  // A sync can move the focused row to another group, which draws it anew: put the focus back on the picked row.
  const focused = useRef<Element | null>(null);
  const onPick = (key: string) => {
    focused.current = document.activeElement;
    pick(key);
  };
  useEffect(() => {
    if (!focused.current || focused.current.isConnected || document.activeElement !== document.body) return;
    focused.current = null;
    list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  });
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
      <Head inbox={inbox} entries={entries} now={now} tab={tab} onTab={setTab} />
      <div ref={list} className="kd-pulls-main">
        <SyncState inbox={inbox} onSignIn={onSignIn} />
        {entries.length > 0 && listed.length === 0 && <p className="kd-pulls-note">{shownTab.none}</p>}
        {listed.length > 0 && (
          <PullList
            entries={listed}
            toReview={tab === "yours" ? entries.filter((e) => e.group === "review").length : 0}
            now={now}
            picked={at?.key ?? null}
            onPick={onPick}
            folds={folds}
            onFold={fold}
            only={only}
            menu={({ pull: p }) =>
              rowMenu(p, keyOf(p) === at?.key, { onReview: () => review(p), onSelfReview: () => selfReview(p) })
            }
          />
        )}
      </div>
      {shown && (
        <Preview
          pull={shown}
          now={now}
          picked={at?.pull === shown}
          onReview={() => review(shown)}
          onSelfReview={() => selfReview(shown)}
        />
      )}
      {listed.length > 0 && <Foot />}
    </section>
  );
}
