import { useEffect, useState } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import { bridge } from "../bridge.js";

/** The plan each session runs a phase of, for a plan's one row in the sidebar and in a coordinator's overview, kept up to date as plan files change. */
export function usePlans(ids: readonly string[]): ReadonlyMap<string, PlanView> {
  const [plans, setPlans] = useState<ReadonlyMap<string, PlanView>>(new Map());
  // Sorted, so the sidebar reordering its rows doesn't ask main again.
  const key = [...ids].sort().join(" ");
  useEffect(() => {
    const watched = key === "" ? [] : key.split(" ");
    const stops = watched.map((id) =>
      bridge().plan.watch(id, (view) =>
        setPlans((now) => {
          const next = new Map(now);
          if (view) next.set(id, view);
          else next.delete(id);
          return next;
        }),
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [key]);
  return plans;
}
