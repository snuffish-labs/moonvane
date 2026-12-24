// The standing rules you began to write and haven't saved, by the coordinator on whose Rules page they stand. The page
// draws them and the coordinator's conversation says that one waits there, and those are two separate React trees.

/** The question in a session's chat that led to a draft. */
export type RuleSource = { session: string; name: string; at: number };

export type RuleDraft = {
  key: string;
  /** The coordinator's folder in the repository it is for. */
  folder: string;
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

/** The key of the draft from a question. The same session can ask the same thing again, so the time is in it. */
export const draftKey = (from: RuleSource) => `${from.session}/${from.at}`;

export class RuleDrafts {
  #kept: Readonly<Record<string, Kept>> = {};
  #listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  of = (coordinator: string): Kept => this.#kept[coordinator] ?? NONE;

  /**
   * Begins a draft with `text` for the repository of `folder`, and returns its key. One from the same question that is
   * there already stays as you left it, whatever its coordinator suggests by now. Of those you began yourself each folder
   * has one at most, whose key is the folder.
   */
  begin(coordinator: string, folder: string, from: RuleSource | null, text: string): string {
    const key = from ? draftKey(from) : folder;
    const { drafts, saved } = this.of(coordinator);
    if (!drafts.some((d) => d.key === key))
      this.#set(coordinator, { drafts: [...drafts, { key, folder, text, from }], saved });
    return key;
  }

  write(coordinator: string, key: string, text: string): void {
    const { drafts, saved } = this.of(coordinator);
    this.#set(coordinator, { drafts: drafts.map((d) => (d.key === key ? { ...d, text } : d)), saved });
  }

  /** Takes a draft off the page, because you discarded it or `saved` it as a rule. */
  end(coordinator: string, key: string, how: "discarded" | "saved"): void {
    const { drafts, saved } = this.of(coordinator);
    const fromQuestion = drafts.some((d) => d.key === key && d.from !== null);
    this.#set(coordinator, {
      drafts: drafts.filter((d) => d.key !== key),
      saved: how === "saved" && fromQuestion ? [...saved, key] : saved,
    });
  }

  #set(coordinator: string, kept: Kept): void {
    this.#kept = { ...this.#kept, [coordinator]: kept };
    for (const fn of this.#listeners) fn();
  }
}
