// Which mentions in work item discussions came after MoonVane first read them (plan DO8), kept in devops-mentions.json
// in the profile: Needs you lists those until you answer or set them aside. No Electron import, so tests use real
// files.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { workItemKeyOf } from "./item.js";
import type { Discussion, ReadDiscussion, SetAside } from "./protocol.js";

/**
 * `since` has when each organization was first asked for: a mention written before that is an old one. `told` holds the
 * later ones already told of, and `aside` those you said Not now to, both as `organization/item/comment`. Neither
 * forgets an item that is no longer read, since a reopened or reassigned one comes back with the same mentions.
 */
type Kept = { account: string; since: Map<string, string>; told: Set<string>; aside: Set<string> };

const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const areTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((t) => typeof t === "string");

function keptOf(data: unknown): Kept {
  if (!isObject(data) || typeof data.account !== "string" || !isObject(data.since))
    throw new Error("it isn't a list of mentions");
  const since = new Map<string, string>();
  for (const [organization, at] of Object.entries(data.since)) {
    if (!isTime(at)) throw new Error(`${organization} has no time it was first read`);
    since.set(organization, at);
  }
  // A file from before Not now has none aside.
  const aside = data.aside ?? [];
  if (!areTexts(data.told) || !areTexts(aside)) throw new Error("its mentions aren't lists");
  return { account: data.account, since, told: new Set(data.told), aside: new Set(aside) };
}

/** What the window asks to set aside, checked where it enters main. */
export function setAsideOf(value: unknown): SetAside {
  const { organization, id } = workItemKeyOf(value);
  const { comment, aside } = value as Record<string, unknown>;
  if (!Number.isSafeInteger(comment) || typeof aside !== "boolean")
    throw new Error("Setting a mention aside needs its comment's number and whether to");
  return { organization, id, comment: Number(comment), aside };
}

const mentionsIn = (d: ReadDiscussion) =>
  d.comments.filter((c) => c.mentionsYou).map((c) => `${d.organization}/${d.id}/${c.id}`);

/** What the mention that waits is. */
function standing(d: ReadDiscussion, { since, aside }: Kept): Discussion["mention"] {
  if (d.waits !== "you") return null;
  if (aside.has(`${d.organization}/${d.id}/${d.comment.id}`)) return "aside";
  const first = since.get(d.organization);
  return first !== undefined && Date.parse(d.comment.created) > Date.parse(first) ? "new" : "old";
}

export class MentionNotes {
  readonly #file: string;
  #kept: Kept | null = null;
  /** The file is there and couldn't be read, so it isn't written over. */
  #unread = false;
  /** Something noted isn't on disk yet, also after a write that failed: the next read writes it. */
  #unwritten = false;
  #written: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** Reads what is kept. A broken file is set aside: rejects with why and where it went. */
  async load(): Promise<void> {
    try {
      const data = await readJsonFile(this.#file);
      this.#kept = data === undefined ? null : keptOf(data);
    } catch (err) {
      // The disk's own error: the file itself may be fine, so this run's notes stay in memory.
      if (err instanceof Error && "code" in err) {
        this.#unread = true;
        throw err;
      }
      const aside = `${this.#file}.corrupt`;
      await rename(this.#file, aside);
      throw new Error(`${err instanceof Error ? err.message : String(err)}. It is set aside as ${aside}`);
    }
  }

  /**
   * Notes that `account` asks for the discussions in `organizations`, at `now`: what was written before the first time is
   * old, also when that read fails. Rejects when it couldn't be kept.
   */
  ask(account: string, organizations: readonly string[], now: Date): Promise<void> {
    // Another account has other mentions, and nothing of theirs has been read.
    if (this.#kept?.account !== account) this.#kept = { account, since: new Map(), told: new Set(), aside: new Set() };
    const { since } = this.#kept;
    for (const organization of organizations) {
      if (since.has(organization)) continue;
      since.set(organization, now.toISOString());
      this.#unwritten = true;
    }
    return this.#keep();
  }

  /**
   * Says for each discussion read whether the mention that waits is new: written after its organization was first asked
   * for. `added` are the discussions with a new mention not told of yet, and `written` rejects when that couldn't be kept.
   */
  read(discussions: readonly ReadDiscussion[]): {
    items: Discussion[];
    added: Discussion[];
    written: Promise<void>;
  } {
    const kept = this.#kept;
    if (!kept) throw new Error("No mentions have been asked for");
    const { told } = kept;
    const items = discussions.map((d) => ({ ...d, mention: standing(d, kept) }));
    const added = items.filter((d) => d.mention === "new" && !told.has(`${d.organization}/${d.id}/${d.comment.id}`));
    // An earlier mention in the same discussion goes along, so it isn't told of when the last is deleted.
    for (const mention of added.flatMap(mentionsIn)) told.add(mention);
    if (added.length > 0) this.#unwritten = true;
    return { items, added, written: this.#keep() };
  }

  /**
   * Sets a discussion's mentions aside, or takes that back. An earlier one goes along, so it doesn't wait in its place
   * when the last is deleted. It counts at once, and gives the discussion as it is now; `written` rejects when it
   * couldn't be kept.
   */
  setAside(d: Discussion, aside: boolean): { discussion: Discussion; written: Promise<void> } {
    if (!this.#kept) throw new Error("No mentions have been read yet");
    for (const mention of mentionsIn(d)) {
      if (aside) this.#kept.aside.add(mention);
      else this.#kept.aside.delete(mention);
    }
    this.#unwritten = true;
    const written = this.#unread
      ? Promise.reject(new Error(`${this.#file} couldn't be read, so this lasts until MoonVane quits`))
      : this.#keep();
    return { discussion: { ...d, mention: standing(d, this.#kept) }, written };
  }

  #data() {
    if (!this.#kept) return null;
    const { account, since, told, aside } = this.#kept;
    return { account, since: Object.fromEntries(since), told: [...told], aside: [...aside] };
  }

  /** Writes what isn't on disk yet: one write at a time, each with everything noted by then. */
  #keep(): Promise<void> {
    if (!this.#unwritten || this.#unread) return Promise.resolve();
    const write = this.#written.then(async () => {
      this.#unwritten = false;
      try {
        await writeJsonAtomic(this.#file, this.#data());
      } catch (err) {
        this.#unwritten = true;
        throw err;
      }
    });
    this.#written = write.catch(() => undefined);
    return write;
  }
}
