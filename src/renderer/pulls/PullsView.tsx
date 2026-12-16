import { useEffect, useState } from "react";
import type { PostComment, PostOutcome, Vote } from "../../devops-post.js";
import type { PullThread } from "../../devops-threads.js";
import type { FileDiff } from "../../diff.js";
import type { Inbox, InboxGroup, InboxPull } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";
import { ageOf } from "../window/sessions.js";
import { PullReview } from "./PullReview.js";
import "./pulls.css";

/** The inbox's groups, in the order they show, with their headings. */
const GROUPS: { group: InboxGroup; title: string }[] = [
  { group: "waiting", title: "Waiting on you" },
  { group: "updated", title: "Updated since your review" },
  { group: "reviewed", title: "You reviewed" },
  { group: "yours", title: "Yours" },
];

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

/** The preview's checks: the build, the blocking policies that pass, or why Azure DevOps wouldn't say. */
function Checks({ checks }: { checks: InboxPull["checks"] }) {
  if ("error" in checks) return <p className="kd-pulls-error">Couldn't read the checks: {checks.error}</p>;
  const build = { passed: "Build passed", failed: "Build failed", running: "Build running", none: "No build policy" };
  const { passed, required } = checks.policies;
  return (
    <p className="kd-pulls-note">
      {build[checks.build]}
      {required > 0 && ` · ${passed} of ${required} required policies pass`}
    </p>
  );
}

/** What the sidebar counts: the pull requests that want something from you. */
export function pullsCount(inbox: Inbox): number {
  if (inbox.state !== "synced") return 0;
  return inbox.pulls.filter((p) => p.group === "waiting" || p.group === "updated").length;
}

/** Pull request ids repeat across organizations, so a key names both. */
const keyOf = (p: InboxPull) => `${p.organization}/${p.id}`;

/** "AL" for Anna Lind: the first letters of the first two words. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

const ageSince = (iso: string, now: number) => ageOf(Math.max(0, now - Date.parse(iso)));

/** "synced just now" under a minute (ageOf's "now"), else "synced 5m ago". */
function syncedWhen(at: string, now: number): string {
  const age = ageSince(at, now);
  return age === "now" ? "synced just now" : `synced ${age} ago`;
}

function Row({ pull, now, picked, onPick }: { pull: InboxPull; now: number; picked: boolean; onPick: () => void }) {
  // Picked by a click or Enter only: following focus or the pointer would change the preview on the way to its link.
  return (
    <li>
      <button type="button" className="kd-pulls-row" aria-pressed={picked} onClick={onPick}>
        <span className="kd-pulls-avatar" aria-hidden="true">
          {initials(pull.author.name)}
        </span>
        <span className="kd-pulls-lines">
          <span className="kd-pulls-line">
            <span className="kd-pulls-id">!{pull.id}</span>
            <span className="kd-pulls-name">{pull.title}</span>
            {pull.draft && <span className="kd-pulls-tag">draft</span>}
            <BuildTag checks={pull.checks} />
            <span className="kd-pulls-age">{ageSince(pull.created, now)}</span>
          </span>
          <span className="kd-pulls-meta">
            {pull.group === "yours" ? "You" : pull.author.name} · {pull.repository} · {pull.target} ← {pull.source}
          </span>
        </span>
      </button>
    </li>
  );
}

/** Claude's first read of this push (plan M3 F2/F3): where it is, or its summary and the order to read the files in. */
function FirstReadPart({ firstRead }: { firstRead: InboxPull["firstRead"] }) {
  if (!firstRead) return null;
  return (
    <>
      <h3 className="kd-pulls-preview-head">Claude's first read</h3>
      {firstRead.state === "queued" && <p className="kd-pulls-note">Claude reads this after the ones before it.</p>}
      {firstRead.state === "reading" && <p className="kd-pulls-note">Claude is reading this pull request.</p>}
      {firstRead.state === "failed" && (
        <p className="kd-pulls-error">Claude couldn't read this push: {firstRead.error}</p>
      )}
      {firstRead.state === "read" && (
        <>
          <p className="kd-pulls-summary">{firstRead.read.summary}</p>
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
    </>
  );
}

function Preview({ pull, now, onReview }: { pull: InboxPull; now: number; onReview: () => void }) {
  return (
    <aside className="kd-pulls-preview" aria-label="Preview">
      <p className="kd-pulls-meta">
        !{pull.id} · {pull.project} · {pull.repository}
      </p>
      <h2 className="kd-pulls-preview-title">{pull.title}</h2>
      <p className="kd-pulls-meta">
        {pull.author.name} wants to merge {pull.source} into {pull.target} · {ageSince(pull.created, now)}
        {pull.draft && " · draft"}
      </p>
      <FirstReadPart firstRead={pull.firstRead} />
      <h3 className="kd-pulls-preview-head">Checks</h3>
      <Checks checks={pull.checks} />
      <h3 className="kd-pulls-preview-head">Reviewers</h3>
      {pull.reviewers.length === 0 && <p className="kd-pulls-note">No reviewers yet.</p>}
      <ul className="kd-pulls-reviewers">
        {pull.reviewers.map((r) => (
          <li key={r.id} className="kd-pulls-reviewer">
            <span className="kd-pulls-avatar" aria-hidden="true">
              {initials(r.name)}
            </span>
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
      <span className="kd-pulls-actions">
        <Button variant="primary" onClick={onReview}>
          Review changes
        </Button>
        <a className="kd-button" data-variant="secondary" href={pull.url} target="_blank" rel="noreferrer">
          Open in Azure DevOps ↗
        </a>
      </span>
    </aside>
  );
}

/** "synced 2m ago", and why the latest sync failed while the list is the last good one. */
function SyncLine({ inbox, now }: { inbox: Extract<Inbox, { state: "synced" }>; now: number }) {
  return (
    <>
      <p className="kd-pulls-note">Azure DevOps · {syncedWhen(inbox.at, now)}</p>
      {inbox.error && (
        <p className="kd-pulls-error" role="alert">
          The latest sync failed, so this is the list from before: {inbox.error}
        </p>
      )}
      {inbox.failures.map((f) => (
        <p key={f.organization} className="kd-pulls-error" role="alert">
          Couldn't read {f.organization}: {f.error}
        </p>
      ))}
    </>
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
  lines,
  threads,
  post,
}: {
  inbox: Inbox;
  now: number;
  /** Opens Settings, where Accounts signs in. */
  onSignIn: () => void;
  /** The bridge's `kladler.pulls.diff`, `lines`, `threads` and `post`, for Review changes. */
  diff: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<FileDiff[]>;
  lines: (blob: string) => Promise<string[]>;
  threads: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullThread[]>;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    vote: Vote,
  ) => Promise<PostOutcome>;
}) {
  // The row the preview shows: the one last picked, else the first.
  const [picked, setPicked] = useState<string | null>(null);
  // The pull request whose changes are open, by key, so a sync's new copy of it keeps the review open.
  const [reviewing, setReviewing] = useState<string | null>(null);
  const pulls =
    inbox.state === "synced" ? GROUPS.flatMap(({ group }) => inbox.pulls.filter((p) => p.group === group)) : [];
  const shown = pulls.find((p) => keyOf(p) === picked) ?? pulls[0];
  const reviewed = pulls.find((p) => keyOf(p) === reviewing);
  // A sync that drops the pull request (merged, abandoned) ends its review for good: the inbox shows again.
  useEffect(() => {
    if (reviewing !== null && !reviewed) setReviewing(null);
  }, [reviewing, reviewed]);
  if (reviewed)
    return (
      <PullReview
        pull={reviewed}
        now={now}
        syncedAt={inbox.state === "synced" ? inbox.at : ""}
        diff={diff}
        lines={lines}
        threads={threads}
        post={post}
        onBack={() => setReviewing(null)}
      />
    );
  return (
    <section className="kd-pulls" aria-label="Pull requests">
      <div className="kd-pulls-main">
        <h1 className="kd-pulls-title">Pull requests</h1>
        {inbox.state === "signed-out" && (
          <>
            <p className="kd-pulls-note">
              Sign in to Azure DevOps in Settings › Accounts to see the pull requests you review and your own.
            </p>
            <Button variant="secondary" onClick={onSignIn}>
              Open Settings
            </Button>
          </>
        )}
        {inbox.state === "syncing" && <p className="kd-pulls-note">Reading your pull requests from Azure DevOps…</p>}
        {inbox.state === "failed" && (
          <p className="kd-pulls-error" role="alert">
            Couldn't read your pull requests from Azure DevOps: {inbox.error}
          </p>
        )}
        {inbox.state === "synced" && <SyncLine inbox={inbox} now={now} />}
        {inbox.state === "synced" && pulls.length === 0 && (
          <p className="kd-pulls-note">No open pull request waits on you, and you have none open.</p>
        )}
        {GROUPS.map(({ group, title }) => {
          const rows = pulls.filter((p) => p.group === group);
          if (rows.length === 0) return null;
          return (
            <section key={group} className="kd-pulls-group" aria-label={title}>
              <h2 className="kd-pulls-caps">
                {title} · {rows.length}
              </h2>
              <ul className="kd-pulls-list">
                {rows.map((p) => (
                  <Row key={keyOf(p)} pull={p} now={now} picked={p === shown} onPick={() => setPicked(keyOf(p))} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {shown && (
        <Preview
          pull={shown}
          now={now}
          onReview={() => {
            setPicked(keyOf(shown));
            setReviewing(keyOf(shown));
          }}
        />
      )}
    </section>
  );
}
