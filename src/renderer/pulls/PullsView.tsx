import type {
  Definitions,
  Inbox,
  InboxPull,
  MergeAsk,
  MergeState,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { modKey } from "../keys.js";
import type { Reviewing } from "./count.js";
import { findLead } from "./find.js";
import { leadOf } from "./lead.js";
import { MergeDialog, type MergePull } from "./MergeDialog.js";
import { byNext, keyOf, type NextPull } from "./next.js";
import { opensAuthorView, PullBody, PullPanel } from "./PullDetail.js";
import { PullList } from "./PullList.js";
import { PullReview } from "./PullReview.js";
import { type PullLines, TABS, usePullLines } from "./pull-lines.js";
import { MergeStep, mergeOf, type OnMerge, sentKey } from "./ready.js";
import { syncWords } from "./sync-words.js";
import { LeftOut, ViewMenu } from "./ViewMenu.js";
import { PLAIN, peopleIn, repositoriesIn } from "./view.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

const mac = navigator.userAgent.includes("Macintosh");

/** The keys the list answers to, at its foot. */
const FOOT: readonly [keys: readonly string[], what: string][] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, close here"],
  [["↵"], "review"],
  [["N"], "next to review"],
  [["⇥"], "switch list"],
  [["V"], "group, sort, filter"],
  [["/"], "find"],
];
/** While the View menu is open, where the keys are its. */
const VIEW_FOOT: typeof FOOT = [
  [["↑", "↓"], "next, previous"],
  [["↵"], "pick"],
  [["Esc"], "close"],
];
/** While you look for something, where the keys are the Find box's. */
const FIND_FOOT: typeof FOOT = [
  [["Esc"], "clear"],
  [["↑", "↓"], "next, previous"],
  [["↵"], "open"],
];

/** The group of board B1 for a row: what the open row's primary button and its Start review beside it do. */
function rowMenu(pull: InboxPull, picked: boolean, act: { onReview: () => void; onSelfReview: () => void }) {
  // Enter starts the review of the picked row only; a right-click doesn't pick.
  const first: MenuAction = {
    label: opensAuthorView(pull) ? "Work through comments" : "Start review",
    ...(picked ? { keys: "↵" } : {}),
    onSelect: act.onReview,
  };
  return [[first, ...(opensAuthorView(pull) ? [{ label: "Start review", onSelect: act.onSelfReview }] : [])]];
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

/** "synced 2m ago", as the head says it, with where from on hover. */
function SyncLine({ inbox, now }: { inbox: Extract<Inbox, { state: "synced" }>; now: number }) {
  const source = sourceOf(inbox.pulls);
  return (
    <p className="kd-pulls-sync" title={`Azure DevOps${source ? ` · ${source}` : ""}`}>
      {syncWords(inbox, now)}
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

/** Looks through every pull request of the shown tab, also those in a folded group (board PL-find). */
function Find({ find }: { find: PullLines["find"] }) {
  return (
    <label className="kd-pulls-find">
      <input
        ref={find.box}
        aria-label="Find a pull request"
        placeholder="Find"
        spellCheck={false}
        value={find.query}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={find.onKeyDown}
      />
      <Kbd keys={find.query ? "Esc" : "/"} />
    </label>
  );
}

/** Where the list would be when it has none to show: nothing found, all left out by the view, or an empty tab. */
function NoRows({ tab, find, viewing }: PullLines) {
  if (find.of === 0 && viewing.hides > 0)
    return (
      <EmptyState scene="same" line={`The view leaves out every pull request here, ${viewing.hides} in all.`}>
        <Button variant="secondary" onClick={() => viewing.bringBack(PLAIN)}>
          Show them
        </Button>
      </EmptyState>
    );
  if (find.words.length === 0 || find.of === 0) return <p className="kd-pulls-note">{tab.none}</p>;
  const under = tab.value === "everything" ? "No open pull request" : `No pull request under ${tab.label}`;
  const where = viewing.hides > 0 ? `${under} that the view shows` : under;
  return (
    <EmptyState
      scene="same"
      line={`${where} matches “${find.query.trim()}”. Titles, numbers, people, branches and tasks were searched.`}
    >
      <Button variant="secondary" kbd="Esc" onClick={find.clear}>
        Clear
      </Button>
    </EmptyState>
  );
}

/** The view's head (board PL-list): the title, the tabs with how many each lists, and where the list comes from. */
function Head(props: { inbox: Inbox; now: number; lines: PullLines }) {
  const { inbox, now, lines } = props;
  const { all, entries, viewing } = lines;
  return (
    <header className="kd-pulls-head">
      <h1 className="kd-pulls-title">Pull requests</h1>
      {inbox.state === "synced" && (
        <>
          <RadioGroup
            className="kd-segmented"
            aria-label="Show"
            value={lines.tab.value}
            onValueChange={(v) => lines.setTab(TABS.find((t) => t.value === v)?.value ?? "everything")}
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
          <Find find={lines.find} />
          <ViewMenu
            view={viewing.view}
            onView={viewing.set}
            open={viewing.open}
            onOpen={viewing.setOpen}
            repositories={repositoriesIn(all)}
            people={peopleIn(all)}
          />
        </>
      )}
    </header>
  );
}

/** The keys that act now. */
function footOf({ viewing, find, listed }: PullLines): typeof FOOT {
  if (viewing.open) return VIEW_FOOT;
  if (find.words.length === 0) return FOOT;
  return listed.length > 0 ? FIND_FOOT : FIND_FOOT.slice(0, 1);
}

function Foot({ keys: foot }: { keys: typeof FOOT }) {
  return (
    <footer className="kd-pulls-foot">
      {foot.map(([keys, what]) => (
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

/** The bridge's `moonvane.pulls.merge`: asked only by the dialog's button. */
type Merge = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, ask: MergeAsk) => Promise<MergeState>;

/** The inbox itself: its head, the list with what stands over it, the picked one beside it when wide, and its keys. */
function InboxList(props: {
  inbox: Inbox;
  now: number;
  list: RefObject<HTMLDivElement | null>;
  lines: PullLines;
  onSignIn: () => void;
  onReview: (pull: InboxPull) => void;
  onSelfReview: (pull: InboxPull) => void;
  onTogether: (pulls: InboxPull[]) => void;
  merge: Merge;
  onMergeFailed: (why: string) => void;
}) {
  const { inbox, now, list, lines, onSignIn, onReview, onSelfReview, onTogether, merge, onMergeFailed } = props;
  const { all, listed, find, viewing, at, opened, wide } = lines;
  const finding = find.words.length > 0;
  const chips = <LeftOut view={viewing.view} onView={viewing.bringBack} />;
  const left = all.filter((a) => !lines.ordered.some((e) => e.pull === a.pull));
  const isPicked = (p: InboxPull) => keyOf(p) === at?.key;
  // A sync can move the focused row to another group, which draws it anew: put the focus back on the picked row.
  const focused = useRef<Element | null>(null);
  const onPick = (key: string) => {
    focused.current = document.activeElement;
    lines.pick(key);
  };
  const [merging, setMerging] = useState<MergePull | null>(null);
  // Azure DevOps has these: the list shows them until a sync drops them.
  const [sent, setSent] = useState<readonly string[]>([]);
  const onMergeOf = (e: NextPull): OnMerge => {
    const ready = mergeOf(e, inbox, sent);
    if (ready === null || typeof ready === "string") return ready;
    return () => {
      onPick(keyOf(e.pull));
      setMerging(ready);
    };
  };
  const acts = (e: NextPull) => ({
    onReview: () => onReview(e.pull),
    onSelfReview: () => onSelfReview(e.pull),
    onMerge: onMergeOf(e),
  });
  useEffect(() => {
    if (!focused.current || focused.current.isConnected || document.activeElement !== document.body) return;
    focused.current = null;
    list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  });
  const beside = listed.find((e) => e.pull === (at?.pull ?? listed[0]?.pull));
  return (
    <section
      ref={lines.region}
      className="kd-pulls"
      aria-label="Pull requests"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (inbox.state !== "synced") return;
        const entry = listed.find((x) => isPicked(x.pull));
        const onMerge = entry ? onMergeOf(entry) : null;
        lines.onKeyDown(e, {
          review: onReview,
          together: onTogether,
          merge: typeof onMerge === "function" ? onMerge : null,
        });
      }}
    >
      <Head inbox={inbox} now={now} lines={lines} />
      <div ref={list} className="kd-pulls-main">
        <SyncState inbox={inbox} onSignIn={onSignIn} />
        {all.length > 0 && listed.length === 0 && (
          <>
            {chips}
            <NoRows {...lines} />
          </>
        )}
        {listed.length > 0 && (
          <PullList
            sections={lines.sections}
            by={viewing.view.group}
            lead={finding ? findLead(lines.ordered, find.of, find.query) : leadOf(lines.ordered, left)}
            words={find.words}
            now={now}
            picked={at?.key ?? null}
            onPick={onPick}
            folds={lines.folds}
            onFold={lines.fold}
            room={lines.room}
            opened={wide ? undefined : opened}
            onOpen={(key) => {
              onPick(key);
              lines.toggle(key);
            }}
            onTogether={onTogether}
            body={(e) => <PullBody entry={e} picked={isPicked(e.pull)} {...acts(e)} />}
            // Once it is open, its body has the button.
            step={(e) => {
              const onMerge = onMergeOf(e);
              return onMerge && (wide || keyOf(e.pull) !== opened) ? <MergeStep onMerge={onMerge} /> : null;
            }}
            menu={(e) => rowMenu(e.pull, isPicked(e.pull), acts(e))}
          >
            {chips}
          </PullList>
        )}
      </div>
      {wide && beside && <PullPanel entry={beside} picked={isPicked(beside.pull)} {...acts(beside)} />}
      {(listed.length > 0 || finding) && <Foot keys={footOf(lines)} />}
      {merging && (
        <MergeDialog
          pull={merging}
          merge={async (ask) => {
            const state = await merge(merging, ask);
            setSent((s) => [...s, sentKey(merging)]);
            return state;
          }}
          onLate={onMergeFailed}
          onClose={() => {
            setMerging(null);
            lines.refocus();
          }}
        />
      )}
    </section>
  );
}

/**
 * The pull request inbox (⇧⌘P, plan M3 R3): teammates' Azure DevOps pull requests you review, and your own, by what
 * to do next (plan PL2), the first one open in place (plan PL3), or beside the list in a wide window.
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
  merge,
  onMergeFailed,
  yours,
  startReview,
  row = null,
  open: request,
  onOpened,
  onReviewing,
  onTogether,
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
   * "list" to go back to the list, or a pull request to open from elsewhere, by key: Needs you's (YP8) in the author
   * view on one thread, the palette's (no thread) as ↵ on its row opens it. Null when none is asked.
   */
  open: { key: string; thread: number | null } | "list" | null;
  /** The asked pull request is open (or gone), so the request can be dropped. */
  onOpened: () => void;
  /** The teammate's pull request open in the review, for the window's breadcrumb and status bar. */
  onReviewing: (r: Reviewing | null) => void;
  /** Reviews these one after another, each once the one before has your vote; without it the first one opens. */
  onTogether?: (pulls: InboxPull[]) => void;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: PostVote,
  ) => Promise<PostOutcome>;
  merge: Merge;
  /** Why a merge failed, when this view was left before Azure DevOps answered. */
  onMergeFailed: (why: string) => void;
  /** Settings › Vim's Wrap at the ends, for the review's motions. */
  wrap?: boolean;
}) {
  // The pull request whose changes are open, by key, so a sync's new copy of it keeps the review open.
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Your own pull request opens in the author view, unless you chose to read it as a reviewer does.
  const [asReviewer, setAsReviewer] = useState(false);
  const entries = inbox.state === "synced" ? byNext(inbox.pulls, now) : [];
  const inList = usePullLines(entries, row);
  const reviewed = entries.find((e) => keyOf(e.pull) === reviewing)?.pull;
  const show = (p: InboxPull, at: OpenAt) => {
    inList.pick(keyOf(p));
    const here = () => {
      setReviewing(keyOf(p));
      setAsReviewer(at.asReviewer);
      setStartAt(at.thread);
    };
    if (!startReview) return here();
    void startReview(p, at).then((inSession) => inSession || here());
  };
  const review = (p: InboxPull) => show(p, { asReviewer: !opensAuthorView(p), thread: null });
  // Needs you or the palette asked for a pull request: open it, once. Needs you's opens the author view on its thread;
  // the palette's opens as ↵ on its row does.
  const [startAt, setStartAt] = useState<number | null>(null);
  const asked = useRef({ show, pick: inList.pick });
  asked.current = { show, pick: inList.pick };
  useEffect(() => {
    if (request === null) return;
    if (request === "list") {
      setReviewing(null);
      return onOpened();
    }
    const p = inbox.state === "synced" ? inbox.pulls.find((x) => keyOf(x) === request.key) : undefined;
    if (p)
      asked.current.show(p, { asReviewer: request.thread === null && !opensAuthorView(p), thread: request.thread });
    else {
      // Not synced yet: it opens here once a sync brings it.
      asked.current.pick(request.key);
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
        key={reviewing}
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
    <InboxList
      inbox={inbox}
      now={now}
      list={list}
      lines={inList}
      onSignIn={onSignIn}
      onReview={review}
      onTogether={onTogether ?? (([first]) => first && review(first))}
      onSelfReview={(p) => show(p, { asReviewer: true, thread: null })}
      merge={merge}
      onMergeFailed={onMergeFailed}
    />
  );
}
