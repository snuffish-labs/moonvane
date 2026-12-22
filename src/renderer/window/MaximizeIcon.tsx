/**
 * Lucide's maximize-2 and minimize-2, as the stage's buttons have them. Drawn here since the window and the Plan pane
 * load at start, and importing Lucide there would add its code to the first paint.
 */
export function MaximizeIcon({ maximized }: { maximized: boolean }) {
  return (
    <svg
      className="lucide"
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      style={{ strokeWidth: "var(--stroke-icon)" }}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={maximized ? "m14 10 7-7M20 10h-6V4M3 21l7-7M4 14h6v6" : "M15 3h6v6M21 3l-7 7M3 21l7-7M9 21H3v-6"} />
    </svg>
  );
}
