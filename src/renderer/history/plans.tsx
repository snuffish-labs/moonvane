// Plans in History (plan HO3b, board I · 4 The chain in History): a plan run as phases as one group, its header and
// then each phase's session in order, and the plan's preview with how full each phase's session got.

import type { CSSProperties } from "react";
import type { PastSession } from "../../ipc.js";
import type { PastPlan } from "../../plans.js";
import { Button } from "../../ui/components/Button.js";
import { fuzzyMatches } from "../fuzzy.js";
import { ageOf } from "../window/sessions.js";

/** A plan's row in History: the header (no `phase`), or one phase that ran, each with the session it reopens. */
export type PlanRow = { plan: PastPlan; phase?: PastPlan["ran"][number] };

/** "944k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** What a plan is called: its title, else its file. */
const planName = (plan: PastPlan) => plan.title ?? plan.file;

/** A phase as History names it: `Phase 2 · Payment service`, or only its number while the plan can't be read. */
const phaseName = ({ number, name }: PastPlan["ran"][number]) => `Phase ${number}${name ? ` · ${name}` : ""}`;

/**
 * The Plans filter's rows: each plan whose name, file or phases hold `query`, the one whose sessions ran last first, its
 * header first and then its phases in order, each with its past session. A phase whose transcript is gone has no row;
 * the header reopens the newest phase that has one, and a plan with none is left out.
 */
export function planRows(
  plans: readonly PastPlan[],
  sessions: readonly PastSession[],
  query: string,
): { session: PastSession; plan: PlanRow }[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  const groups = plans.flatMap((plan) => {
    const text = [planName(plan), plan.file, ...plan.ran.map(phaseName)].join(" ");
    if (q && !fuzzyMatches(q, text)) return [];
    const phases = plan.ran.flatMap((phase) => {
      const session = byId.get(phase.session);
      return session ? [{ session, plan: { plan, phase } }] : [];
    });
    const newest = phases.at(-1);
    const ran = Math.max(...phases.map((p) => p.session.lastModified));
    return newest ? [{ ran, rows: [{ session: newest.session, plan: { plan } }, ...phases] }] : [];
  });
  return groups.sort((a, b) => b.ran - a.ran).flatMap((g) => g.rows);
}

/** The tokens of the phases whose transcript says, added up. */
const total = (plan: PastPlan) => plan.ran.reduce((sum, p) => sum + (p.tokens ?? 0), 0);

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
  const most = Math.max(1, ...plan.ran.map((p) => p.tokens ?? 0));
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
    </aside>
  );
}
