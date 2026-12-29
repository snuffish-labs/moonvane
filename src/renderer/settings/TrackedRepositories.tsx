// Settings › Accounts' Repositories you track (decision 2057, board GH-track): find one of yours on GitHub and tick it.
// Only those are read and shown.

import type { IssueRow, Repositories, Repository } from "@moonvane/github/protocol";
import { type KeyboardEvent, useCallback, useEffect, useId, useState } from "react";
import type { GitHubBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { markedRuns } from "../find/marked-runs.js";

/** How many found repositories show at once: more words find the rest. */
const SHOWN = 8;
const DAY = 24 * 60 * 60_000;

/** "2h ago", and in months and years for what has rested that long. */
function pushedAgo(iso: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(iso));
  const days = Math.floor(ms / DAY);
  if (days >= 365) return `${Math.floor(days / 365)}y ago`;
  if (days >= 30) return `${Math.floor(days / 30)}mo ago`;
  const age = ageOf(ms);
  return age === "now" ? "just now" : `${age} ago`;
}

/** What of a tracked repository is yours; `pulls` is undefined while it hasn't been read. */
function yoursNote(pulls: number | undefined, issues: number): string {
  if (pulls === undefined) return "Not read yet.";
  if (pulls + issues === 0) return "Nothing is yours right now.";
  const what = [
    pulls > 0 && (pulls === 1 ? "1 pull request" : `${pulls} pull requests`),
    issues > 0 && (issues === 1 ? "1 issue" : `${issues} issues`),
  ].filter(Boolean);
  return `${what.join(" and ")} ${pulls + issues === 1 ? "is" : "are"} yours.`;
}

export function TrackedRepositories({
  gitHub,
  tracked,
  pulls,
  issues,
  now,
}: {
  gitHub: GitHubBridge;
  tracked: Record<string, string>;
  /** How many open pull requests are yours in each, by id; one that hasn't been read isn't there. */
  pulls: Record<string, number>;
  /** Your open issues in them. */
  issues: readonly IssueRow[];
  now: number;
}) {
  // null while GitHub is asked.
  const [all, setAll] = useState<Repositories | { error: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useCallback(() => {
    setAll(null);
    gitHub.repositories().then(setAll, (err: unknown) => setAll({ error: errorText(err) }));
  }, [gitHub]);
  useEffect(ask, [ask]);
  const act = (work: Promise<void>) => {
    setError(null);
    work.catch((err: unknown) => setError(errorText(err)));
  };
  const failed = all && "error" in all ? all.error : null;
  const found = all && "repositories" in all ? all : null;
  // One that was renamed since you ticked it has its new name.
  const rows = Object.entries(tracked)
    .map(([id, name]) => ({ id, name: found?.repositories.find((r) => r.id === id)?.name ?? name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Repositories you track, {rows.length}</h2>
      {error && (
        <p className="kd-settings-error" role="alert">
          {error}
        </p>
      )}
      <div className="kd-settings-rows">
        {found ? (
          <Find
            repositories={found.repositories}
            tracked={tracked}
            now={now}
            onToggle={(repo) => act(repo.id in tracked ? gitHub.stopTracking(repo.id) : gitHub.track(repo))}
          />
        ) : (
          <div className="kd-settings-row">
            {failed ? (
              <>
                <span className="kd-settings-text kd-settings-note kd-settings-error">{failed}</span>
                <Button variant="secondary" onClick={ask}>
                  Try again
                </Button>
              </>
            ) : (
              <span className="kd-settings-note">Asking GitHub for your repositories…</span>
            )}
          </div>
        )}
        {found?.hidden && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">
              An organization of yours asks for its own sign-in first, so its repositories aren't here. Authorize the
              GitHub CLI for it on GitHub, under Settings › Applications.
            </span>
          </div>
        )}
        {rows.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">None yet. MoonVane reads a repository once you tick it.</span>
          </div>
        )}
        {rows.map(({ id, name }) => (
          <div key={id} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{name}</span>
              <span className="kd-settings-note">
                {yoursNote(pulls[id], issues.filter((i) => i.repositoryId === id).length)}
              </span>
            </div>
            <Button
              variant="secondary"
              aria-label={`Stop tracking ${name}`}
              onClick={() => act(gitHub.stopTracking(id))}
            >
              Stop tracking
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Find({
  repositories,
  tracked,
  now,
  onToggle,
}: {
  repositories: Repository[];
  tracked: Record<string, string>;
  now: number;
  onToggle: (repository: Repository) => void;
}) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useId();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches =
    words.length === 0 ? [] : repositories.filter((r) => words.every((w) => r.name.toLowerCase().includes(w)));
  const shown = matches.slice(0, SHOWN);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || shown.length === 0) return;
    if (e.key === "ArrowDown") setAt((at + 1) % shown.length);
    else if (e.key === "ArrowUp") setAt((at + shown.length - 1) % shown.length);
    else if (e.key === "Enter" && shown[at]) onToggle(shown[at]);
    else return;
    e.preventDefault();
  };
  const many = repositories.length === 1 ? "your 1 repository" : `your ${repositories.length} repositories`;
  const matching = `${matches.length} of ${many} ${matches.length === 1 ? "matches" : "match"}`;
  return (
    <div className="kd-track">
      <input
        className="kd-track-find"
        type="search"
        role="combobox"
        aria-label="Find a repository to track"
        aria-expanded={shown.length > 0}
        aria-controls={list}
        aria-activedescendant={shown[at] && `${list}-${shown[at].id}`}
        placeholder={`Find one of ${many}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
      />
      {words.length > 0 && (
        <p className="kd-track-count" role="status">
          {matches.length > SHOWN ? `${matching}. The ${SHOWN} last pushed to:` : matching}
        </p>
      )}
      <div id={list} role="listbox" aria-label="Repositories found" aria-multiselectable="true" data-in-page="">
        {shown.map((repo, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the field above has the keys, as in any combobox.
          <div
            key={repo.id}
            id={`${list}-${repo.id}`}
            className="kd-track-row"
            role="option"
            tabIndex={-1}
            aria-selected={repo.id in tracked}
            data-at={i === at || undefined}
            onClick={() => {
              setAt(i);
              onToggle(repo);
            }}
          >
            <input type="checkbox" tabIndex={-1} aria-hidden="true" checked={repo.id in tracked} readOnly />
            <span className="kd-track-name">
              {markedRuns(repo.name, words).map((run) =>
                run.on ? <mark key={run.at}>{run.text}</mark> : <span key={run.at}>{run.text}</span>,
              )}
            </span>
            <span className="kd-settings-note">pushed to {pushedAgo(repo.pushed, now)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
