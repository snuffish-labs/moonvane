// The standing rules you began to write and haven't saved, by the coordinator on whose Rules page they stand. The page
// draws them and the coordinator's conversation says that one waits there, and those are two separate React trees.

/** The question in a session's chat that led to a draft. */
export type RuleSource = { session: string; name: string; at: number };

export type RuleDraft = {
  key: string;
  text: string;
  /** Null for one you began yourself, on the page. */
  from: RuleSource | null;
};

type Kept = {
  drafts: readonly RuleDraft[];
  /** The keys of the drafts from a question that you saved. */
  saved: readonly string[];
};

const NONE: Kept = { drafts: [], saved: [] };

/** The key of the draft you began on the page: there is one at most. */
const YOURS = "yours";

/** The same session can ask the same thing again, so the time is in it. */
export const draftKey = (from: RuleSource | null) => (from ? `${from.session}/${from.at}` : YOURS);

export class RuleDrafts {
  #kept: Readonly<Record<string, Kept>> = {};
  #listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  of = (coordinator: string): Kept => this.#kept[coordinator] ?? NONE;

  /**
   * Begins a draft with `text`, and returns its key. One from the same question that is there already stays as you left
   * it, whatever its coordinator suggests by now.
   */
  begin(coordinator: string, from: RuleSource | null, text: string): string {
    const key = draftKey(from);
    const { drafts, saved } = this.of(coordinator);
    if (!drafts.some((d) => d.key === key)) this.#set(coordinator, { drafts: [...drafts, { key, text, from }], saved });
    return key;
  }

  write(coordinator: string, key: string, text: string): void {
    const { drafts, saved } = this.of(coordinator);
    this.#set(coordinator, { drafts: drafts.map((d) => (d.key === key ? { ...d, text } : d)), saved });
  }

  /** Takes a draft off the page, because you discarded it or `saved` it as a rule. */
  end(coordinator: string, key: string, how: "discarded" | "saved"): void {
    const { drafts, saved } = this.of(coordinator);
    this.#set(coordinator, {
      drafts: drafts.filter((d) => d.key !== key),
      saved: how === "saved" && key !== YOURS ? [...saved, key] : saved,
    });
  }

  #set(coordinator: string, kept: Kept): void {
    this.#kept = { ...this.#kept, [coordinator]: kept };
    for (const fn of this.#listeners) fn();
  }
}
