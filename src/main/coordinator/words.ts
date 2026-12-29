// What a coordinator may act under while the user is away, and what it did (decision 0078). A word is a quote from a
// message the user typed to that coordinator, found here and not taken from the model. A standing rule is one the user
// typed in the window for a repository (decision 0092). An answer of theirs to a question the coordinator asked itself is
// a word too, made here of what main saw them answer (decision 0086). Kept in the profile's `coordinators.json`, a word by the
// coordinator's link (`Sessions.linkOf`) and a rule by the repository. No Electron import, so tests drive it directly.
//
// It writes at once rather than in a queue: a message to a session is checked, logged and sent in one go, so nothing
// can end its word in between.

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { type RemovedTurn, RULE_CHARS } from "@moonvane/core/protocol";
import { FILES, itemNamed, ownPart } from "../../shared/copied.js";
import type { DecidedBy, Since, TakenBack } from "../../shared/decided.js";
import type { Rules } from "../../shared/rules.js";
import type { QuietCount } from "../sessions/sessions.js";

/** The fewest characters a quote may have, but for one that asks for what `SENDS` finds. */
const SHORTEST = 8;
/** "push it", "open PR", "set auto-merge". Such a quote may be short, and is widened to its whole sentence. */
const SENDS = /\bpush|\bprs?\b|\b(auto)?merg|\bauto[\s-]?complet/iu;
/** What turns a sentence around or puts a condition on it, in English and Swedish. A quote that leaves one out is widened too. */
const TURNS = new RegExp(
  String.raw`\b(${[
    "not|cannot|never|no|nor|none|nothing|without|unless|until|till|except|only|if|when|once|before|after|but|first|wait|hold",
    "as soon as|as long as|(do|does|did|ca|wo|is|are|should|must|would|could)n['’]?t",
    "inte|ej|aldrig|ingen|inget|inga|utan|om|ifall|när|innan|förrän|tills|efter|först|bara|men|vänta|så fort|så snart",
  ].join("|")})(?!\p{L})`,
  "iu",
);
/** Where a sentence ends: at its mark, an empty line, the next item of a list, or what stands for something left out. */
const ENDS = /[.!?…]+(?=\s|$)|\n\s*\n|\n(?=\s*([*•-]|\d+[.)])\s)|\0/gu;

/** Something the user typed to a coordinator, for the work it has now. */
type Typed = { at: number; text: string };

/** `work over`: none of the coordinator's sessions was open any more. `rewound`: the user took its message out of the chat. */
type Ending = { at: number; why: "taken back" | "work over" | "rewound" };

type Word = {
  id: string;
  /** As the user typed it, on one line. */
  quote: string;
  /** When they sent the message it is from, or gave the answer it is. */
  saidAt: number;
  /** Null while the coordinator may act under it. */
  ended: Ending | null;
  /** The coordinator's own question that it answers (decision 0086); absent for a quote from a message. */
  question?: string;
};

/** What the user typed in the window for a repository's coordinators, on one line; it stands until they remove it. */
type Rule = { id: string; text: string };

/**
 * What a message may go under: a good word of the coordinator, with when they gave it for an answer of theirs, or with
 * `rule` a standing rule of its repository.
 */
type Allowed = { id: string; text: string; rule: false; saidAt: number; answered?: number } | (Rule & { rule: true });

/** A message a coordinator sent a session without asking the user. */
type Decision = {
  id: string;
  at: number;
  /** The session's link. */
  session: string;
  text: string;
  /** What the coordinator says of it, for the user. */
  summary: string;
  /** The id of the word or the standing rule it was sent under. */
  word: string;
  /** The standing rule's text, which outlives the rule; absent under a word. */
  rule?: string;
  /** Its session was marked done, and is open again for it. */
  opened?: true;
  /**
   * When Claude got it, and how many turns the session had run by then; null while it waits, and when it never got it.
   * Absent for one from before MoonVane kept this, which Claude most likely got.
   */
  got?: { at: number; turns: number } | null;
  /** `heard`: the coordinator had a turn on that. */
  back?: TakenBack & { heard?: true };
};

/** A decision that was taken back, with the word or the standing rule it was sent under. */
export type TookBack = Decision & { back: NonNullable<Decision["back"]>; quote: string };

type Kept = {
  typed: Typed[];
  /** The work items home named in messages to it, by number and title: others wrote the titles. */
  items: string[];
  /** The paths of the files the user attached to messages to it; absent from before MoonVane kept them. */
  files?: string[];
  words: Word[];
  decisions: Decision[];
  /** A session of its was open when that was last looked at: once none is, its words end. */
  working: boolean;
};

const NOTHING: Kept = { typed: [], items: [], words: [], decisions: [], working: false };

const ENDED: Record<Ending["why"], string> = {
  "taken back": "The person took that word back",
  "work over": "That word ended with the work it was for: none of your sessions was open any more",
  rewound: "The person took the message that word is from out of the conversation",
};

const newId = () => randomBytes(4).toString("hex");
const oneLine = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\s\0]+/g, " ")
    .trim();
const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** Part of a written word or number, and what can join two: `non-breaking`, `don't`, `1,500`, or a mark no one sees. */
const LETTER = "[\\p{L}\\p{M}\\p{N}]";
const JOINT = "['’.,:/_\\p{Pd}\\p{Cf}]";
/** Before a number and after one what makes it another: `-50`, `1 500`, `10%`, and `C++`. */
const BEFORE_NUMBER = "(?<![-−+±~<>≤≥]|\\p{N}\\s)(?=\\p{N})|(?!\\p{N})";
const AFTER = "(?![%‰+#]|(?<=\\p{N})\\s\\p{N}|(?<=\\p{N})\\s[%‰])";

/** The paths of the files a message carries, as `renderer/chat/files.ts` lists them. */
function attachedIn(text: string): string[] {
  const lists = `\n${text}`.split(`\n${FILES}\n`).slice(1);
  return lists.flatMap((list) => {
    const lines = list.split("\n");
    const end = lines.findIndex((line) => !/^- ./.test(line));
    return (end < 0 ? lines : lines.slice(0, end)).map((line) => line.slice(2));
  });
}

const evenSpaces = (path: string) => path.replace(/\s/g, " ");

const patternOf = (quote: string) => oneLine(quote).split(" ").map(escaped).join("\\s+");

/**
 * Finds `quote` in a message: letter for letter but for case and runs of spaces, and never from or to the middle of a
 * word or number. Otherwise "able to land" would be found in "unable to land".
 */
const finderOf = (quote: string) =>
  new RegExp(`(?<!${LETTER}${JOINT}?)(?:${BEFORE_NUMBER})${patternOf(quote)}(?!${JOINT}?${LETTER})${AFTER}`, "giu");

/** The whole sentences of `text` that its part from `start` to `end` stands in. */
function sentenceOf(text: string, start: number, end: number): string {
  const ends = [...text.matchAll(ENDS)];
  const from = ends.findLast((e) => e.index + e[0].length <= start);
  const to = /[.!?…]$/.test(text.slice(start, end)) ? end : (ends.find((e) => e.index >= end)?.index ?? text.length);
  return text.slice(from ? from.index + from[0].length : 0, to).replace(/^[\s*•-]+/, "");
}

/** Whether `whole` says a "not", an "if" or the like that its part `quote` leaves out. */
const turnsMore = (whole: string, quote: string) => TURNS.test(whole.replace(quote, "\0"));

export class Words {
  #file: string;
  #failed: (err: unknown) => void;
  #changed: () => void;
  /** By the coordinator's link. */
  #kept: Record<string, Kept> = {};
  /** By the repository's path (`repositoryIn`), oldest first. */
  #rules: Record<string, Rule[]> = {};
  /** A coordinator kept here was in the list. Before that a launch may not have brought them back yet. */
  #seen = false;

  /** `changed` hears of each change; `failed` why one couldn't be written. */
  constructor(file: string, failed: (err: unknown) => void, changed: () => void) {
    this.#file = file;
    this.#failed = failed;
    this.#changed = changed;
  }

  /** Reads what the last run kept. A file that can't be read is set aside, and the error says where. */
  load(): void {
    if (!existsSync(this.#file)) return;
    try {
      const data: unknown = JSON.parse(readFileSync(this.#file, "utf8"));
      const rules = rulesOf(data);
      // An earlier version kept what a message quoted too.
      const own = (t: Typed) => ({ ...t, text: ownPart(t.text) });
      this.#kept = Object.fromEntries(
        Object.entries(keptOf(data)).map(([link, kept]) => [link, { ...kept, typed: kept.typed.map(own) }]),
      );
      this.#rules = rules;
    } catch (err) {
      const broken = this.#file.replace(/\.json$/, ".broken.json");
      renameSync(this.#file, broken);
      throw new Error(`It is set aside as ${broken}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Home names `item` in the message it is about to send a coordinator. */
  named(coordinator: string, item: { id: number; title: string }): void {
    const kept = this.#of(coordinator);
    const name = itemNamed(item);
    if (kept.items.includes(name)) return;
    this.#note({ ...this.#kept, [coordinator]: { ...kept, items: [...kept.items, name] } });
  }

  /** The user sent `text` to a coordinator. What came along from Azure DevOps, or stands quoted, isn't theirs. */
  typed(coordinator: string, text: string): void {
    const own = ownPart(text).normalize("NFC");
    if (!own) return;
    const kept = this.#of(coordinator);
    const attached = attachedIn(text);
    const files = attached.length === 0 ? {} : { files: [...new Set([...(kept.files ?? []), ...attached])] };
    const typed = [...kept.typed, { at: Date.now(), text: own }];
    this.#note({ ...this.#kept, [coordinator]: { ...kept, ...files, typed } });
  }

  /**
   * `text` of a coordinator with the path of each file the user attached as it is on disk: a model writes an ordinary
   * space for the narrow no-break one macOS puts before AM and PM. A path that could be two of the files stays as written.
   */
  withPaths(coordinator: string, text: string): string {
    const files = this.#of(coordinator).files ?? [];
    if (files.length === 0) return text;
    // The longest first: one file's path can begin another's.
    const patterns = files.toSorted((a, b) => b.length - a.length).map((f) => escaped(f).replace(/\s/g, "\\s"));
    return text.replace(new RegExp(patterns.join("|"), "gu"), (written) => {
      const [file, other] = files.filter((f) => evenSpaces(f) === evenSpaces(written));
      return file !== undefined && other === undefined ? file : written;
    });
  }

  /**
   * The user rewound a coordinator's chat, or took a turn out of it, and `left` is what they typed that is still in it.
   * `removed`: what they said in that turn, and when it was. What reads the same elsewhere goes too: a word could be from
   * either.
   */
  rewound(coordinator: string, left: readonly string[], removed?: RemovedTurn): void {
    const linesOf = (texts: readonly string[] = []) => new Set(texts.map((text) => oneLine(ownPart(text))));
    const gone = linesOf(removed?.said);
    const still = new Set([...linesOf(left)].filter((line) => !gone.has(line)));
    const kept = this.#of(coordinator);
    const typed = kept.typed.filter((t) => still.has(oneLine(t.text)));
    // No message holds an answer, and the chat goes back to a wake too. So only one from before the last message left
    // surely stands, or before the first that reads the same.
    const last = [...still].findLast((text) => typed.some((t) => oneLine(t.text) === text));
    const until = typed.find((t) => oneLine(t.text) === last)?.at ?? 0;
    const answerStands = (at: number) =>
      removed ? !removed.spans.some(({ from, to }) => from <= at && (to === null || at < to)) : at < until;
    const stands = (w: Word) =>
      w.question === undefined
        ? typed.some((t) => t.at === w.saidAt && t.text.match(finderOf(w.quote)))
        : answerStands(w.saidAt);
    const words = ending(kept.words, "rewound", (w) => !stands(w));
    this.#note({ ...this.#kept, [coordinator]: { ...kept, typed, words } });
  }

  /**
   * Which coordinators there are, by link: null while a session of its is open, else since when none may have been. One
   * whose last session closed starts over: its words from until then end, and what the user typed until then can't be
   * quoted again. One that is gone is forgotten, but for what one of `sessions`, the links of all that are open, is
   * still to be told no longer stands.
   */
  follow(open: ReadonlyMap<string, number | null>, sessions: ReadonlySet<string>): void {
    const links = Object.keys(this.#kept);
    const owed = (kept: Kept) => kept.decisions.filter((d) => d.back?.told === "waits" && sessions.has(d.session));
    this.#seen ||= Object.entries(this.#kept).some(([link, kept]) => open.has(link) || owed(kept).length > 0);
    if (!this.#seen) return;
    const next = Object.fromEntries(
      Object.entries(this.#kept).flatMap(([link, kept]): [string, Kept][] => {
        const over = open.get(link);
        if (over === undefined) {
          const decisions = owed(kept);
          if (decisions.length === 0) return [];
          const others = kept.typed.length + kept.words.length + kept.decisions.length - decisions.length;
          return [[link, others === 0 ? kept : { ...NOTHING, decisions }]];
        }
        const working = over === null;
        if (working === kept.working) return [[link, kept]];
        if (working) return [[link, { ...kept, working }]];
        // `typed` tells `rules` which taken back quotes are from this work. An answer is in no message, so its end does.
        const isPast = (w: Word) => w.saidAt <= over;
        const words = kept.words.map((w) =>
          w.question !== undefined && w.ended?.why === "taken back" && isPast(w) ? { ...w, ended: null } : w,
        );
        const typed = kept.typed.filter((t) => t.at > over);
        return [[link, { ...kept, working, typed, words: ending(words, "work over", isPast) }]];
      }),
    );
    if (links.some((link) => next[link] !== this.#kept[link])) this.#note(next);
  }

  /** The word for `quote`, from the newest message it stands in. Throws why it is none. */
  note(coordinator: string, quote: string): Word {
    const asked = oneLine(quote);
    if ([...asked].length < SHORTEST && !SENDS.test(asked))
      throw new Error(`“${asked}” is too short to be a word: quote at least ${SHORTEST} characters.`);
    if (!/\p{L}/u.test(asked)) throw new Error(`“${asked}” says nothing: quote words the person typed.`);
    const kept = this.#of(coordinator);
    const finder = finderOf(asked);
    const typed = kept.typed.map((t) => ({ ...t, text: without(kept.items, t.text) })).toReversed();
    for (const { at, text } of typed) {
      const still = standing(text, at, kept.words);
      const [found] = still.matchAll(finder);
      if (!found) continue;
      const { index } = found;
      const whole = sentenceOf(still, index, index + found[0].length);
      const quoted = oneLine(SENDS.test(asked) || turnsMore(whole, found[0]) ? whole : found[0]);
      const known = kept.words.find((w) => !w.ended && w.saidAt === at && w.quote === quoted);
      if (known) return known;
      const word: Word = { id: newId(), quote: quoted, saidAt: at, ended: null };
      this.#save({ ...this.#kept, [coordinator]: { ...kept, words: [...kept.words, word] } });
      return word;
    }
    if (typed.some(({ text }) => text.match(finder)))
      throw new Error(`The person took “${asked}” back, so it is no word any more.`);
    throw new Error(
      `“${asked}” stands in no message the person typed to you for this work. Quote them letter for letter, from one message, and only from what they wrote to you here.`,
    );
  }

  /** The user answered `question`, which the coordinator asked them itself: their answer is a word as it is. */
  answered(coordinator: string, question: string, answer: string): Word {
    const kept = this.#of(coordinator);
    const word: Word = { id: newId(), quote: oneLine(answer), saidAt: Date.now(), ended: null, question };
    this.#note({ ...this.#kept, [coordinator]: { ...kept, words: [...kept.words, word] } });
    return word;
  }

  list(coordinator: string): Word[] {
    return this.#of(coordinator).words;
  }

  /** The standing rules of a repository. */
  standing(repository: string): readonly Rule[] {
    return this.#rules[repository] ?? [];
  }

  /** The user adds a standing rule for a repository. Only the window asks for this. Throws why it can't be one. */
  addRule(repository: string, text: string): void {
    const rule = oneLine(text);
    if (!/\p{L}/u.test(rule)) throw new Error("A rule needs words that say what the coordinator may do.");
    if (rule.length > RULE_CHARS)
      throw new Error(`A rule has at most ${RULE_CHARS} characters, and this one has ${rule.length}.`);
    const rules = this.standing(repository);
    if (rules.some((r) => r.text.toLowerCase() === rule.toLowerCase())) throw new Error("You have this rule already.");
    this.#save(this.#kept, { ...this.#rules, [repository]: [...rules, { id: newId(), text: rule }] });
  }

  /** The user removes a standing rule. Only the window asks for this. What was sent under it stays in the log. */
  removeRule(repository: string, id: string): void {
    const { [repository]: rules = [], ...others } = this.#rules;
    const left = rules.filter((r) => r.id !== id);
    this.#note(this.#kept, left.length === 0 ? others : { ...others, [repository]: left });
  }

  /** What a coordinator of `folders`, each with its repository, may decide without the user, for the window. */
  rules(coordinator: string, folders: readonly { folder: string; repository: string }[]): Rules {
    const { typed, words, decisions } = this.#of(coordinator);
    const all = Object.values(this.#kept).flatMap((kept) => kept.decisions);
    return {
      // One from earlier work has no message left here.
      words: words
        .filter(
          (w) =>
            !w.ended ||
            (w.ended.why === "taken back" && (w.question !== undefined || typed.some((t) => t.at === w.saidAt))),
        )
        .map(({ id, quote, saidAt, ended, question }) => ({
          ...{ id, quote, saidAt, takenBack: ended !== null, ...(question === undefined ? {} : { answer: true }) },
          used: decisions.filter((d) => d.word === id).length,
        })),
      standing: folders.flatMap(({ folder, repository }) =>
        this.standing(repository).map(({ id, text }) => ({
          ...{ id, folder, text },
          usedAt: all.flatMap((d) => (d.word === id ? [d.at] : [])).toSorted((a, b) => a - b),
        })),
      ),
    };
  }

  /**
   * What a coordinator may write to `session`, which works in `repository`, under: its word `id`, or that repository's
   * standing rule with that id. Throws why it may not, also for a rule of one of the `others` it works in.
   */
  good(
    coordinator: string,
    { repository, others }: { repository: string; others: readonly string[] },
    session: string,
    id: string,
  ): Allowed {
    const { words, decisions } = this.#of(coordinator);
    const rule = this.standing(repository).find((r) => r.id === id);
    if (rule) {
      // The rule outlives a take-back, so without this the same message could go right after it.
      if (decisions.some((d) => d.word === id && d.session === session && d.back))
        throw new Error(
          "The person took back what you sent that session under this standing rule, so it covers nothing more there. It still stands for your other sessions.",
        );
      return { ...rule, rule: true };
    }
    if (others.some((other) => this.standing(other).some((r) => r.id === id)))
      throw new Error(
        `The standing rule ${id} isn't for the repository that session works in, so it covers nothing there.`,
      );
    const word = words.find((w) => w.id === id);
    if (!word)
      throw new Error(
        `You have no word and no standing rule ${id}. note_word makes a word, and list_words lists both as they are now.`,
      );
    if (word.ended) throw new Error(`${ENDED[word.ended.why]}, so nothing goes under it.`);
    return { id, text: word.quote, rule: false, saidAt: word.saidAt, ...answeredAt(word) };
  }

  /** Logs what a coordinator is about to send. Throws when it can't be written, and then nothing may be sent. */
  decide(coordinator: string, sending: Omit<Decision, "id" | "at" | "got" | "back">): Decision {
    const decision = { id: newId(), at: Date.now(), ...sending, got: null };
    const kept = this.#of(coordinator);
    this.#save({ ...this.#kept, [coordinator]: { ...kept, decisions: [...kept.decisions, decision] } });
    return decision;
  }

  /** A decision that never reached its session isn't one. */
  undecide(coordinator: string, id: string): void {
    const kept = this.#of(coordinator);
    const decisions = kept.decisions.filter((d) => d.id !== id);
    this.#note({ ...this.#kept, [coordinator]: { ...kept, decisions } });
  }

  /** What a coordinator sent after `at` and you didn't take back; null for nothing. */
  decidedSince(coordinator: string, at: number): QuietCount | null {
    const since = this.#of(coordinator).decisions.filter((d) => d.at > at && !d.back);
    const last = since.at(-1);
    return last ? { count: since.length, at: last.at } : null;
  }

  /** What every coordinator decided, for the window. */
  decided(): DecidedBy {
    return Object.fromEntries(
      Object.entries(this.#kept).map(([link, { decisions, words }]) => [
        link,
        decisions.map(({ id, at, session, summary, word, rule, opened, back }) => ({
          ...{ id, at, session, summary, word: rule ?? quoteOf(words, word) },
          ...(rule === undefined ? answeredAt(words.find((w) => w.id === word)) : { rule: true }),
          ...(opened ? { opened } : {}),
          ...(back ? { back: shownBack(back) } : {}),
        })),
      ]),
    );
  }

  /** Claude got the message of decision `id`, in a session that had run `turns` turns. */
  got(id: string, turns: number): void {
    this.#change(id, (d) => ({ ...d, got: { at: Date.now(), turns } }));
  }

  /** The decisions that are `lost` went with their session's process, so its done mark is back. */
  openedNothing(lost: (decision: Decision) => boolean): void {
    const all = Object.values(this.#kept).flatMap((kept) => kept.decisions);
    for (const { id } of all.filter((d) => d.opened && lost(d)))
      this.#change(id, ({ opened: _, ...decision }) => decision);
  }

  /** Decision `id` and whose it is, by the coordinator's link; null when there is none. */
  decision(id: string): { coordinator: string; decision: Decision } | null {
    for (const [coordinator, { decisions }] of Object.entries(this.#kept)) {
      const decision = decisions.find((d) => d.id === id);
      if (decision) return { coordinator, decision };
    }
    return null;
  }

  /**
   * The user takes decision `id` back. Its word ends, and so does each other one from words that are taken back with it.
   * A standing rule stays, but for that session (`good`).
   */
  takeBack(id: string, now: Pick<TakenBack, "told" | "stopped">): void {
    const found = this.decision(id);
    if (!found || found.decision.back) return;
    const { coordinator, decision } = found;
    const at = Date.now();
    const kept = this.#of(coordinator);
    const decisions = kept.decisions.map((d) => (d.id === id ? { ...d, back: { at, ...now } } : d));
    const own = ending(kept.words, "taken back", (w) => w.id === decision.word);
    const cut = (w: Word) =>
      kept.typed.some((t) => t.at === w.saidAt && !standing(t.text, t.at, own).match(finderOf(w.quote)));
    const words = ending(own, "taken back", cut);
    this.#note({ ...this.#kept, [coordinator]: { ...kept, words, decisions } });
  }

  /** What became of taking decision `id` back. */
  noteBack(id: string, now: { told?: TakenBack["told"]; since?: Since | null; heard?: true }): void {
    this.#change(id, (d) => (d.back ? { ...d, back: { ...d.back, ...now } } : d));
  }

  /** Each decision the user took back that `wanted` wants, oldest first. */
  tookBack(wanted: (one: TookBack, coordinator: string) => boolean): TookBack[] {
    return Object.entries(this.#kept).flatMap(([coordinator, { decisions, words }]) =>
      decisions
        .flatMap((d) => (d.back ? [{ ...d, back: d.back, quote: d.rule ?? quoteOf(words, d.word) }] : []))
        .filter((d) => wanted(d, coordinator)),
    );
  }

  #change(id: string, to: (decision: Decision) => Decision): void {
    const found = this.decision(id);
    if (!found) return;
    const kept = this.#of(found.coordinator);
    const decisions = kept.decisions.map((d) => (d.id === id ? to(d) : d));
    this.#note({ ...this.#kept, [found.coordinator]: { ...kept, decisions } });
  }

  #of(coordinator: string): Kept {
    return this.#kept[coordinator] ?? NOTHING;
  }

  /** Keeps what happened, also when it can't be written: a word that ended has ended. */
  #note(next: Record<string, Kept>, rules = this.#rules): void {
    this.#kept = next;
    this.#rules = rules;
    try {
      this.#write(next, rules);
    } catch (err) {
      this.#failed(err);
    }
    this.#changed();
  }

  /** Keeps what is asked for only once it is written. */
  #save(next: Record<string, Kept>, rules = this.#rules): void {
    this.#write(next, rules);
    this.#kept = next;
    this.#rules = rules;
    this.#changed();
  }

  /** In one rename, so a crash leaves the old file; readable by this user only, since it holds what they typed. */
  #write(coordinators: Record<string, Kept>, rules: Record<string, Rule[]>): void {
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ coordinators, rules }, null, 2)}\n`, { mode: 0o600 });
    // A leftover file keeps the mode it had.
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.#file);
  }
}

const quoteOf = (words: readonly Word[], id: string): string => words.find((w) => w.id === id)?.quote ?? "";

/** When the user gave the answer a word is; nothing for a quote. */
const answeredAt = (word: Word | undefined): { answered?: number } =>
  word?.question === undefined ? {} : { answered: word.saidAt };

/** `words` with those `over` says ended now, for `why`; one that had ended stays as it was. */
function ending(words: readonly Word[], why: Ending["why"], over: (word: Word) => boolean): Word[] {
  return words.map((w) => (w.ended || !over(w) ? w : { ...w, ended: { at: Date.now(), why } }));
}

/**
 * A message without what the user took back since they sent it, so no other quote brings that back.
 */
function standing(text: string, at: number, words: readonly Word[]): string {
  const over = words.filter((w) => w.ended?.why === "taken back" && w.ended.at >= at);
  const isLong = (w: Word) => [...w.quote].length >= SHORTEST;
  // An answer can be as short as "go", which would be found inside other words. A short quote is a sentence of its own.
  const short = over.filter((w) => !isLong(w) && w.question === undefined);
  return without(
    over.filter(isLong).map((w) => w.quote),
    short.reduce((left, { quote }) => withoutSentence(quote, left), text),
  );
}

/** `text` with a null character for each sentence that is `quote` and nothing else. */
const withoutSentence = (quote: string, text: string): string =>
  text.replace(finderOf(quote), (found: string, at: number) => {
    const whole = oneLine(sentenceOf(text, at, at + found.length));
    return whole.toLowerCase() === oneLine(found).toLowerCase() ? "\0" : found;
  });

/** `text` with a null character for each of `parts`, which no quote can reach over. */
const without = (parts: readonly string[], text: string): string =>
  parts.reduce((left, part) => left.replace(new RegExp(patternOf(part), "giu"), "\0"), text);

const isTime = (v: unknown): v is number => typeof v === "number";
const isText = (v: unknown): v is string => typeof v === "string";
const isTyped = (v: unknown): v is Typed => isObject(v) && isTime(v.at) && isText(v.text);
const isEnding = (v: unknown): v is Ending =>
  isObject(v) && isTime(v.at) && isText(v.why) && Object.hasOwn(ENDED, v.why);
const isWord = (v: unknown): v is Word =>
  isObject(v) &&
  isText(v.id) &&
  isText(v.quote) &&
  isTime(v.saidAt) &&
  (v.ended === null || isEnding(v.ended)) &&
  (v.question === undefined || isText(v.question));
const isSince = (v: unknown): v is Since =>
  isObject(v) && [v.turns, v.commits, v.files].every(isTime) && (v.subject === null || isText(v.subject));
const TOLD: readonly unknown[] = ["never", "waits", "told"] satisfies TakenBack["told"][];
const isBack = (v: unknown): v is NonNullable<Decision["back"]> =>
  isObject(v) &&
  isTime(v.at) &&
  TOLD.includes(v.told) &&
  (v.since == null || isSince(v.since)) &&
  (v.stopped === undefined || v.stopped === true);
const isGot = (v: unknown) => isObject(v) && isTime(v.at) && isTime(v.turns);
/** What the window hears of a take back. */
const shownBack = ({ at, told, stopped, ...back }: NonNullable<Decision["back"]>): TakenBack => ({
  ...{ at, told },
  ...("since" in back ? { since: back.since } : {}),
  ...(stopped ? { stopped } : {}),
});

const isDecision = (v: unknown): v is Decision =>
  isObject(v) &&
  isTime(v.at) &&
  [v.id, v.session, v.text, v.summary, v.word].every(isText) &&
  (v.rule === undefined || isText(v.rule)) &&
  (v.opened === undefined || v.opened === true) &&
  (v.got == null || isGot(v.got)) &&
  (v.back === undefined || isBack(v.back));
const listOf = <T>(v: unknown, is: (one: unknown) => one is T): v is T[] => Array.isArray(v) && v.every(is);

const isKept = (v: unknown): v is Kept =>
  isObject(v) &&
  listOf(v.typed, isTyped) &&
  listOf(v.items, isText) &&
  (v.files === undefined || listOf(v.files, isText)) &&
  listOf(v.words, isWord) &&
  listOf(v.decisions, isDecision) &&
  typeof v.working === "boolean";

const isRule = (v: unknown): v is Rule => isObject(v) && isText(v.id) && isText(v.text);

/** The standing rules in the file; a file from before there were any has none. */
function rulesOf(data: unknown): Record<string, Rule[]> {
  const rules = isObject(data) ? (data.rules ?? {}) : undefined;
  if (!isObject(rules)) throw new Error("its standing rules aren't whole");
  const entries = Object.entries(rules).filter((e): e is [string, Rule[]] => listOf(e[1], isRule));
  if (entries.length !== Object.keys(rules).length) throw new Error("its standing rules aren't whole");
  return Object.fromEntries(entries);
}

/** What the file holds of the coordinators, checked: half of it could make a word of what is none. */
function keptOf(data: unknown): Record<string, Kept> {
  const coordinators = isObject(data) ? data.coordinators : undefined;
  if (!isObject(coordinators)) throw new Error("it holds no coordinators");
  const entries = Object.entries(coordinators).filter((e): e is [string, Kept] => isKept(e[1]));
  if (entries.length !== Object.keys(coordinators).length)
    throw new Error("what it holds of a coordinator isn't whole");
  return Object.fromEntries(entries);
}
