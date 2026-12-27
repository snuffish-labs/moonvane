import { fuzzyScore } from "../fuzzy.js";
import type { Feature, FeatureGroup } from "./features/feature.js";
import { FEATURE_GROUPS } from "./features/index.js";

/** A feature's group and keys, as the line under its name has them. */
export const detailOf = ({ keys }: Feature, group: string, say: (text: string) => string): string =>
  keys ? `${group} · ${say(keys)}` : group;

/**
 * How well `query` finds a feature, or null when it doesn't: each word as ⌘K matches it in the name, else in the group and
 * keys, or as written in the way in, whose prose holds the letters of most words somewhere.
 */
function scoreOf(feature: Feature, group: string, query: string, say: (text: string) => string): number | null {
  const wayIn = say(feature.wayIn);
  let total = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const written = wayIn.toLowerCase().includes(word) ? fuzzyScore(word, [wayIn, ""]) : null;
    const score = fuzzyScore(word, [say(feature.name), detailOf(feature, group, say)]) ?? written;
    if (score === null) return null;
    total += score;
  }
  return total;
}

/**
 * The groups with only the features `query` finds: best first in each group, and the
 * groups by their best. All of them, in their own order, without one. `say` puts this computer's keys in a text.
 */
export function findFeatures(query: string, say: (text: string) => string): FeatureGroup[] {
  if (!query.trim()) return [...FEATURE_GROUPS];
  return FEATURE_GROUPS.map(({ name, features }) => {
    const found = features.flatMap((feature) => {
      const score = scoreOf(feature, name, query, say);
      return score === null ? [] : [{ feature, score }];
    });
    found.sort((a, b) => b.score - a.score);
    return { name, features: found.map((f) => f.feature), score: found[0]?.score ?? 0 };
  })
    .filter((g) => g.features.length > 0)
    .sort((a, b) => b.score - a.score);
}
