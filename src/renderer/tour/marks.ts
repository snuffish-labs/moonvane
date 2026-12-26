// What the Tour marks in its list (plan TR15, board TR-marks): what you haven't tried and what is new since you closed it.

import { type RefObject, useEffect, useState } from "react";
import type { TourMarks } from "../../shared/tour-marks.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import type { Feature, FeatureGroup } from "./features/feature.js";
import { FEATURE_GROUPS } from "./features/index.js";
import { USES } from "./uses.js";

const IDS = FEATURE_GROUPS.flatMap((group) => group.features.map(({ id }) => id));

/** Whether MoonVane can tell that you use it. Some features only show, or are outside the window. */
export const isNoticed = ({ id, commands, line, settings }: Feature): boolean =>
  USES[id] !== undefined || [commands, line, settings].some((claims) => claims !== undefined);

export type Mark = { tried: boolean | null; isNew: boolean };

/** `tried` is null for what nothing notices. */
export const markOf = (feature: Feature, { tried, known }: TourMarks): Mark => ({
  tried: isNoticed(feature) ? Object.hasOwn(tried, feature.id) : null,
  isNew: known !== null && !known.includes(feature.id),
});

/** What the switch over the list shows. */
export type Show = "all" | "untried" | "new";

/** The groups with only the features that the switch over the list shows. */
export function onlyShown(groups: FeatureGroup[], show: Show, marks: TourMarks | null): FeatureGroup[] {
  if (show === "all" || !marks) return groups;
  const isShown = (feature: Feature) => {
    const { tried, isNew } = markOf(feature, marks);
    return show === "new" ? isNew : tried === false;
  };
  return groups
    .map((group) => ({ ...group, features: group.features.filter(isShown) }))
    .filter((group) => group.features.length > 0);
}

/** The marks, null while Settings has them off or before main says them, and why they can't be read. */
export function useMarks(list: RefObject<HTMLElement | null>): { marks: TourMarks | null; error: string | null } {
  const [marks, setMarks] = useState<TourMarks | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const nav = list.current;
    const stop = bridge().tour.marks(setMarks, (err) => setError(errorText(err)));
    return () => {
      stop();
      // All that the list holds is known once the Tour closes. Behind Settings it only waits, still in the page.
      if (!nav?.isConnected) void bridge().tour.closed(IDS);
    };
  }, [list]);
  return { marks, error };
}
