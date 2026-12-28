import type { WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { ReactNode } from "react";
import { sprintOf } from "./groups.js";

/** The end of a row's second line: how the item stands, then its sprint or milestone. */
export function Standing({ item, children }: { item: Pick<WorkItemRow, "sprint">; children: ReactNode }) {
  const sprint = sprintOf(item);
  return (
    <span className="kd-work-standing">
      <span>{children}</span>
      {sprint && <span>{sprint}</span>}
    </span>
  );
}
