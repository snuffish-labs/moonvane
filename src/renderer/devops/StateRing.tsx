import type { NearItem } from "@moonvane/azure-devops/protocol";

const MEANS: Record<NonNullable<NearItem["category"]>, string> = {
  proposed: "Not started",
  inProgress: "In progress",
  resolved: "Resolved",
  finished: "Done",
};

/** What a work item's state means, whatever its team calls it: each has a shape of its own, so it reads without colour. */
export function StateRing({ category, size }: { category: NearItem["category"]; size: 14 | 16 }) {
  return (
    <svg
      className="kd-state-ring"
      data-category={category ?? "unknown"}
      width={size}
      height={size}
      viewBox="0 0 14 14"
      role="img"
      aria-label={category ? MEANS[category] : "Unknown state"}
    >
      <circle cx="7" cy="7" r="5.8" />
      {category === "inProgress" && <path className="kd-state-part" d="M7 3.6A3.4 3.4 0 0 1 7 10.4Z" />}
      {category === "resolved" && <path className="kd-state-part" d="M7 3.6A3.4 3.4 0 1 1 3.6 7H7Z" />}
      {category === "finished" && <path d="M4.4 7.2 6.3 9l3.4-3.7" />}
    </svg>
  );
}
