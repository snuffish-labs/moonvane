// Settings › Needs you & alerts' Quiet hours: a nightly span when a new card only updates the badge, with no bounce,
// notification or sound. No Electron import.

/** The spans the Settings row offers, as "HH:MM-HH:MM" in local time; each crosses midnight. */
export const QUIET_HOURS = ["off", "21:00-07:00", "22:00-08:00", "23:00-07:00"] as const;
export type QuietHours = (typeof QUIET_HOURS)[number];

const minutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Whether `at` (local time) falls in the span: from its start, up to but not at its end. */
export function inQuietHours(quiet: QuietHours, at: Date): boolean {
  if (quiet === "off") return false;
  const [from = "", to = ""] = quiet.split("-");
  const now = at.getHours() * 60 + at.getMinutes();
  const start = minutes(from);
  const end = minutes(to);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}
