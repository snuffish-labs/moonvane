// Plans in History (plan HO3b, board I · 4 The chain in History): a plan run as phases as one group, its header and
// then each phase's session and the handoff it wrote, in order; the plan's preview with how full each phase's session
// got, and a handoff's preview with its sections and what you can do from it.

import { type CSSProperties, useState } from "react";
import type { PastPlan } from "../../main/plans/plans.js";
import type { PastSession } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { fuzzyMatches } from "../fuzzy.js";
import { AskPhase } from "../handoff/AskPhase.js";
import { modKey } from "../keys.js";
import { ageOf } from "../window/sessions.js";

type Ran = PastPlan["ran"][number];

/**
 * A plan's row in History: the header (no `phase`), one phase that ran, or (`handoff`) the handoff that phase wrote,
 * each with the session it reopens.
 */
export type PlanRow = { plan: PastPlan; phase?: Ran; handoff?: true };

/** "944k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** What a plan is called: its title, else its file. */
const planName = (plan: PastPlan) => plan.title ?? plan.file;

/** A phase as History names it: `Phase 2 · Payment service`, or only its number while the plan can't be read. */
const phaseName = ({ number, name }: Ran) => `Phase ${number}${name ? ` · ${name}` : ""}`;

/**
 * The Plans filter's rows: each plan whose name, file, phases or handoffs' text hold `query`, the one whose sessions
 * ran last first, its header first and then each phase and the handoff it wrote, in order, each with its past session.
 * A phase whose transcript is gone has no row; the header reopens the newest phase that has one, a handoff the phase it
 * handed to (else the phase that wrote it), and a plan with none is left out.
 */
export function planRows(
  plans: readonly PastPlan[],
  sessions: readonly PastSession[],
  query: string,
): { session: PastSession; plan: PlanRow }[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  const groups = plans.flatMap((plan) => {
    const text = [planName(plan), plan.file, ...plan.ran.flatMap((p) => [phaseName(p), handoffText(p)])].join(" ");
    if (q && !fuzzyMatches(q, text) && !text.toLowerCase().includes(q)) return [];
    const phases = plan.ran.flatMap((phase) => {
      const session = byId.get(phase.session);
      return session ? [{ session, plan: { plan, phase } }] : [];
    });
    const rows = phases.flatMap((row) => {
      if (!row.plan.phase.handoff) return [row];
      const next = byId.get(nextPhase(plan, row.plan.phase)?.session ?? "");
      return [row, { session: next ?? row.session, plan: { plan, phase: row.plan.phase, handoff: true as const } }];
    });
    const newest = phases.at(-1);
    const ran = Math.max(...phases.map((p) => p.session.lastModified));
    return newest ? [{ ran, rows: [{ session: newest.session, plan: { plan } }, ...rows] }] : [];
  });
  return groups.sort((a, b) => b.ran - a.ran).flatMap((g) => g.rows);
}

/** A handoff's words, for the search: its file and every section. */
function handoffText({ handoff }: Ran): string {
  if (!handoff) return "";
  if ("error" in handoff) return handoff.name;
  return [handoff.name, ...Object.values(handoff.outline).flat()].join(" ");
}

/** The phase a handoff handed to, once it ran. */
const nextPhase = (plan: PastPlan, phase: Ran) =>
  plan.ran.find((p) => p.number === (phase.handoff && "to" in phase.handoff ? phase.handoff.to : phase.number + 1));

/** The tokens of the sessions whose transcript says, added up; one that ran several phases counts once. */
const total = (plan: PastPlan) =>
  [...new Map(plan.ran.map((p) => [p.session, p.tokens ?? 0])).values()].reduce((sum, n) => sum + n, 0);

const LinkIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-history-plan-icon">
    <circle cx="3.5" cy="8" r="2" />
    <circle cx="12.5" cy="8" r="2" />
    <path d="M5.5 8h5" />
  </svg>
);

/** A plan row's text: the header's name and what it holds, or a phase and its session's tokens and age. */
export function PlanRowText({ row, session, now }: { row: PlanRow; session: PastSession; now: number }) {
  const { plan, phase } = row;
  if (!phase) {
    return (
      <>
        <span className="kd-history-name">
          <LinkIcon />
          {planName(plan)}
        </span>
        <span className="kd-history-meta kd-history-mono">
          Plan · {plan.file} · {plan.ran.length} of {plan.phases} phases · {thousands(total(plan))} tokens
        </span>
      </>
    );
  }
  if (row.handoff && phase.handoff) {
    const h = phase.handoff;
    return (
      <span className="kd-history-phase">
        <span className="kd-history-name">
          <LinkIcon />
          Handoff {phase.number} → {"to" in h ? h.to : phase.number + 1}
        </span>
        <span className="kd-history-meta kd-history-mono">
          {h.name.split("/").at(-1)}
          {"tokens" in h ? ` · ${(h.tokens / 1000).toFixed(1)}k tokens` : " · can't be read"}
        </span>
      </span>
    );
  }
  return (
    <span className="kd-history-phase">
      <span className="kd-history-name">{phaseName(phase)}</span>
      <span className="kd-history-meta kd-history-mono">
        Session{phase.tokens === null ? "" : ` · ${thousands(phase.tokens)} tokens`} ·{" "}
        {ageOf(Math.max(0, now - session.lastModified))}
      </span>
    </span>
  );
}

/**
 * A plan's preview: its file and phases, a bar per phase that ran for how full its session's context was at its end,
 * each against the fullest, and Open phase N (↵), which reopens `session`, the newest phase whose transcript is there.
 */
export function PlanPreview(props: { plan: PastPlan; session: string; busy: boolean; onOpen: () => void }) {
  const { plan, session, busy, onOpen } = props;
  const opens = plan.ran.findLast((p) => p.session === session);
  return (
    <aside className="kd-history-preview" aria-label="Preview">
      <h2 className="kd-history-preview-title">{planName(plan)}</h2>
      <p className="kd-history-preview-meta">
        {plan.file} · {plan.ran.length} of {plan.phases} phases
      </p>
      {plan.error && (
        <p className="kd-history-error" role="alert">
          Can't read the plan now: {plan.error}
        </p>
      )}
      <div className="kd-history-actions">
        <Button variant="primary" kbd="↵" disabled={busy} onClick={onOpen}>
          Open phase {opens?.number}
        </Button>
      </div>
      <TokensByPhase plan={plan} />
    </aside>
  );
}

/** A bar per phase that ran for how full its session's context was at its end, each against the fullest. */
function TokensByPhase({ plan }: { plan: PastPlan }) {
  const most = Math.max(1, ...plan.ran.map((p) => p.tokens ?? 0));
  return (
    <>
      <h3 className="kd-history-preview-head">Tokens by phase</h3>
      <ul className="kd-history-tokens" aria-label="Tokens by phase">
        {plan.ran.map((p) => (
          <li key={p.number} className="kd-history-tokens-row">
            <span className="kd-history-tokens-name">{phaseName(p)}</span>
            <span
              className="kd-history-tokens-bar"
              style={{ "--used": `${Math.round(((p.tokens ?? 0) / most) * 100)}%` } as CSSProperties}
            />
            <span className="kd-history-tokens-figure" title={p.tokensError ?? undefined}>
              {p.tokens === null ? "unknown" : thousands(p.tokens)}
            </span>
          </li>
        ))}
      </ul>
      <p className="kd-history-note">Each bar is the session's context at its end, against the fullest.</p>
    </>
  );
}

/** What a handoff's preview can do: open or reopen a phase's past session, ask one, or start again from the handoff. */
export interface HandoffActions {
  mac: boolean;
  busy: boolean;
  /** Whether a past session's transcript is still there to reopen. */
  reopenable: (session: string) => boolean;
  /** Reopens a phase's past session; with `message`, sends it there once it runs. */
  reopen: (session: string, message?: string) => void;
  ask: (from: string, question: string) => Promise<string>;
  startAgain: (file: string) => void;
}

/** The sections a handoff's preview shows, as the board does: what the next phase needs to know. */
const PREVIEW_SECTIONS = [
  { key: "decisions", heading: "Decisions and why" },
  { key: "didntWork", heading: "What didn't work" },
] as const;

/**
 * A handoff's preview: who wrote it and who read it, its decisions, what didn't work and next steps, tokens by phase,
 * and Open phase N+1 (↵), Reopen phase N, Ask phase N and Start again from this handoff (⌘↵).
 */
export function HandoffPreview(props: { plan: PastPlan; phase: Ran; act: HandoffActions }) {
  const { plan, phase, act } = props;
  const [asking, setAsking] = useState(false);
  const h = phase.handoff;
  if (!h) return null;
  const to = "to" in h ? h.to : phase.number + 1;
  const ranNext = nextPhase(plan, phase);
  // The next phase can be reopened only while its transcript is there.
  const next = ranNext && act.reopenable(ranNext.session) ? ranNext : undefined;
  return (
    <aside className="kd-history-preview" aria-label="Preview">
      <h2 className="kd-history-preview-title">
        Handoff {phase.number} → {to}
      </h2>
      <p className="kd-history-preview-meta">{h.name}</p>
      <p className="kd-history-note">
        Written by Claude at the end of phase {phase.number}.{" "}
        {ranNext ? `Read by phase ${to}'s session as its first message.` : `No session has started from it yet.`}
      </p>
      <div className="kd-history-actions">
        {next && (
          <Button variant="primary" kbd="↵" disabled={act.busy} onClick={() => act.reopen(next.session)}>
            Open phase {to}
          </Button>
        )}
        <Button variant="secondary" disabled={act.busy} onClick={() => act.reopen(phase.session)}>
          Reopen phase {phase.number}
        </Button>
        <Button variant="secondary" disabled={act.busy} onClick={() => setAsking(true)}>
          Ask phase {phase.number}
        </Button>
        {"outline" in h && (
          <Button variant="quiet" kbd={modKey(act.mac, "↵")} disabled={act.busy} onClick={() => act.startAgain(h.file)}>
            Start again from this handoff
          </Button>
        )}
      </div>
      {asking && (
        <AskPhase
          phase={phase.number}
          ask={(q) => act.ask(phase.session, q)}
          add={(text) => act.reopen(next?.session ?? phase.session, text)}
          onClose={() => setAsking(false)}
        />
      )}
      {"error" in h ? (
        <p className="kd-history-error" role="alert">
          Can't read the handoff: {h.error}
        </p>
      ) : (
        <>
          {PREVIEW_SECTIONS.map(({ key, heading }) =>
            h.outline[key].length > 0 ? <Section key={key} heading={heading} items={h.outline[key]} /> : null,
          )}
          {h.outline.next.length > 0 && <Section heading={`Next: phase ${to}`} items={h.outline.next} />}
        </>
      )}
      <TokensByPhase plan={plan} />
    </aside>
  );
}

function Section({ heading, items }: { heading: string; items: readonly string[] }) {
  return (
    <>
      <h3 className="kd-history-preview-head">{heading}</h3>
      <ul className="kd-history-handoff-list">
        {items.map((item) => (
          <li key={item} className="kd-history-preview-text">
            {item}
          </li>
        ))}
      </ul>
    </>
  );
}
