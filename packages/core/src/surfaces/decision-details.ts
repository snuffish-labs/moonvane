// What an answered surface decided, read from its tree and the user's reply: the Decision Log's fields.

import {
  type Confidence,
  type DslNode,
  type DslValue,
  dslValueToJson,
  extractSurfaceSummary,
  parseReply,
  type SurfaceReply,
} from "@moonvane/dsl";

export type DecisionOption = { title: string; pros: string[]; cons: string[]; picked: boolean };

export type DecisionRecommendation = {
  /** The recommended option's title. */
  choice: string;
  confidence: Confidence | null;
  why: string;
  cost: string;
};

export type DecisionDetails = {
  /** What the user chose, by title: options, `part: option` for each mixed part, or the action when it has neither. */
  picked: string[];
  recommendation: DecisionRecommendation | null;
  options: DecisionOption[];
  /** The user's comments, one on an option led by its title, then the notes of their pins. */
  comments: string[];
  note: string;
};

const textOf = (v: DslValue | undefined): string => (v?.kind === "string" || v?.kind === "ident" ? v.value : "");

function textsOf(v: DslValue | undefined): string[] {
  const list = v ? dslValueToJson(v) : null;
  return Array.isArray(list) ? list.filter((s) => typeof s === "string") : [];
}

function nodesOf(node: DslNode, kind: string): DslNode[] {
  return [...(node.kind === kind ? [node] : []), ...node.children.flatMap((c) => nodesOf(c, kind))];
}

function pickedOf(picks: readonly string[], reply: SurfaceReply | null, titleOf: (id: string) => string): string[] {
  const mixed = Object.entries(reply?.mix ?? {}).map(([part, option]) => `${part}: ${titleOf(option)}`);
  // A mix starts from the picked option, so its title alone would misstate what was chosen.
  const chosen = [...picks.map(titleOf), ...mixed];
  return chosen.length === 0 && reply?.action ? [reply.action.name] : chosen;
}

/** Reads what was decided on `surface`: `replyDsl` is the user's reply as stored, `picks` the option ids it picked. */
export function decisionDetails(
  surface: DslNode,
  picks: readonly string[],
  replyDsl: string | undefined,
): DecisionDetails {
  const { choices, confidence, recommended } = extractSurfaceSummary(surface);
  const titles = new Map(choices.map((c) => [c.id, c.title]));
  const titleOf = (id: string) => titles.get(id) ?? id;
  const reply = replyDsl ? parseReply(replyDsl).reply : null;
  const recommend = nodesOf(surface, "recommend").at(-1);
  return {
    picked: pickedOf(picks, reply, titleOf),
    recommendation: recommended
      ? {
          choice: titleOf(recommended),
          confidence,
          why: textOf(recommend?.props.why ?? recommend?.args[1]),
          cost: textOf(recommend?.props.cost),
        }
      : null,
    options: nodesOf(surface, "option").map((o) => {
      const id = o.id ?? textOf(o.args[0]);
      return {
        title: titleOf(id),
        pros: textsOf(o.props.pros),
        cons: textsOf(o.props.cons),
        picked: picks.includes(id),
      };
    }),
    comments: [...(reply?.comments ?? []), ...(reply?.pins ?? [])].map(({ target, note }) => {
      const option = titles.get(target);
      return option ? `${option}: ${note}` : note;
    }),
    note: reply?.note ?? "",
  };
}
