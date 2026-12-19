import { earlierVersion, nextVersion } from "../../shared/screen-versions.js";
import { GENERATED_SCREEN } from "./contract.js";

/** A `results.jsonl` line that lets the user's mixed pick go unbuilt as a combined screen (the waiver card). */
export const MIX_WAIVED = "mix-waived";

export type PendingMix = { screen: string; mix: Record<string, string> };

type Line = Record<string, unknown>;

const isMix = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0;

/**
 * The latest mixed pick the user has not seen combined yet, or null.
 *
 * A pick with a non-empty `mix` ("B, with C's header") is pending for its screen. It clears when the user
 * sends a later version of that screen (`-vN`, or `replaces`) as a plain pick: no `mix`, no defer or
 * delegate verdict. A `mix-waived` line for the screen clears it too, and so does a pick sent with
 * `mixSeen` (the user looked at it combined in the screen): that one is never pending. Re-sending the
 * same file, another screen, or vc's own contract and compare screens leave it pending.
 */
type MixTracker = {
  pending: Map<string, Record<string, string>>;
  parent: Map<string, string>;
  seen: string[];
};

function descendsFrom(tracker: MixTracker, screen: string, from: string): boolean {
  for (
    let at = tracker.parent.get(screen), hops = 0;
    at !== undefined && hops <= tracker.seen.length;
    at = tracker.parent.get(at), hops++
  ) {
    if (at === from) return true;
  }
  return false;
}

function clearAncestors(tracker: MixTracker, screen: string, includeSelf: boolean): void {
  if (includeSelf) tracker.pending.delete(screen);
  for (const from of [...tracker.pending.keys()]) {
    if ((includeSelf || from !== screen) && descendsFrom(tracker, screen, from)) tracker.pending.delete(from);
  }
}

function applyMixPick(tracker: MixTracker, screen: string, l: Line): void {
  if (!tracker.parent.has(screen) && !tracker.seen.includes(screen)) {
    const earlier = earlierVersion(tracker.seen, screen, typeof l.replaces === "string" ? l.replaces : null);
    if (earlier) tracker.parent.set(screen, earlier);
    tracker.seen.push(screen);
  }
  const undecided = l.verdict === "defer" || l.verdict === "delegate";
  if (isMix(l.mix) && l.mixSeen === true && !undecided) {
    // Seen combined in the screen: nothing to show first, here or on the versions before it.
    clearAncestors(tracker, screen, true);
  } else if (isMix(l.mix)) {
    // Newest last, so the answer is the latest mix still open.
    tracker.pending.delete(screen);
    tracker.pending.set(screen, l.mix);
  } else if (!undecided) {
    clearAncestors(tracker, screen, false);
  }
}

export function pendingMix(lines: Line[]): PendingMix | null {
  const tracker: MixTracker = { pending: new Map(), parent: new Map(), seen: [] };
  for (const l of lines) {
    if ("type" in l) {
      if (l.type === MIX_WAIVED && typeof l.screen === "string") tracker.pending.delete(l.screen);
      continue;
    }
    const screen = l.screen;
    if (typeof screen !== "string" || GENERATED_SCREEN.test(screen)) continue;
    applyMixPick(tracker, screen, l);
  }
  const last = [...tracker.pending].pop();
  return last ? { screen: last[0], mix: last[1] } : null;
}

/**
 * The deny reason the agent reads when it edits project files before the combined screen. `taken` says
 * which screen names are in use, so the version it asks for is a free one.
 */
export function mixGateReason(p: PendingMix, taken?: (name: string) => boolean): string {
  const parts = Object.entries(p.mix)
    .map(([part, choice]) => `${part} from \`${choice}\``)
    .join(", ");
  return [
    `The user mixed parts on ${p.screen} (${parts}) and has not seen that combination yet.`,
    `Show the combined version first as a new version of that screen (\`${nextVersion(p.screen, taken)}\`, or pass \`replaces: "${p.screen}"\`), and build once the user sends it.`,
    "If the user wants to build without it, call `mcp__vc__skip_combined_mockup` with the screen and why; the user answers on a card.",
  ].join(" ");
}
