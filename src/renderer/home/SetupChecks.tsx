import type { SetupCheck } from "../../main/sessions/setup-checks.js";

/** Home's setup checks at the sidebar's foot (board *First run*): a tick when it's fine, an empty ring when not. */
export function SetupChecks({
  checks,
  onOpenSettings,
}: {
  checks: SetupCheck[];
  onOpenSettings?: (find: string) => void;
}) {
  return (
    <ul className="kd-setup" aria-label="Setup">
      {checks.map((c) => {
        const icon = (
          <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" />
            {c.ok && <path d="M3.5 6.2l1.7 1.6 3.3-3.4" />}
          </svg>
        );
        const text = (
          <span>
            {c.label}
            {!c.ok && c.detail && <span className="kd-sr-only">. {c.detail}</span>}
          </span>
        );
        const find = !c.ok ? c.settingsFind : undefined;
        return (
          <li
            key={c.label}
            className="kd-setup-check"
            data-ok={c.ok || undefined}
            title={find && onOpenSettings ? undefined : (c.detail ?? undefined)}
          >
            {find && onOpenSettings ? (
              <button
                type="button"
                className="kd-setup-action"
                title={c.detail ?? undefined}
                onClick={() => onOpenSettings(find)}
              >
                {icon}
                {text}
              </button>
            ) : (
              <>
                {icon}
                {text}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
