import type { SetupCheck } from "../../setup-checks.js";

/** Home's setup checks at the sidebar's foot (board *First run*): a tick when it's fine, an empty ring when not. */
export function SetupChecks({ checks }: { checks: SetupCheck[] }) {
  return (
    <ul className="kd-setup" aria-label="Setup">
      {checks.map((c) => (
        <li key={c.label} className="kd-setup-check" data-ok={c.ok || undefined} title={c.detail ?? undefined}>
          <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" />
            {c.ok && <path d="M3.5 6.2l1.7 1.6 3.3-3.4" />}
          </svg>
          <span>
            {c.label}
            {!c.ok && c.detail && <span className="kd-sr-only">. {c.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
