// What you send to issues on GitHub (plan GH11, decision 0059): one change to an issue at a time, tries that got no answer
// remembered, and what you approve without network kept in github/outbox.json until there is one. No Electron import.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { type Approved, Outbox, seenOf } from "@moonvane/azure-devops";
import type {
  Edit,
  Give,
  Move,
  Moved,
  ReplyTo,
  Sent,
  StateChoice,
  Unsent,
  Waits,
  WorkItemKey,
} from "@moonvane/azure-devops/protocol";
import { type Changed, type GitHub, NotThere, Offline } from "@moonvane/github";
import type { ChangeTry, CommentTries } from "@moonvane/github/protocol";

type Log = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };
type Issues = Pick<GitHub, "account" | "change" | "comment" | "issue" | "knownIssue" | "login" | "readNow">;

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const nameOf = ({ organization, id }: WorkItemKey) => `${organization}#${id}`;

export class IssueWrites {
  private readonly outbox: Outbox;
  /** Comments that got no answer, by their draft. */
  private readonly unsure = new Map<string, CommentTries>();
  /** Drafts that are in the discussion, with the text that arrived; empty for an earlier text. */
  private readonly arrived = new Map<string, string>();
  /** Changes that may have arrived, by their issue. */
  private readonly tries = new Map<string, ChangeTry[]>();

  constructor(
    private readonly deps: {
      /** The profile folder. */
      profile: string;
      gitHub: Issues;
      /** What waits has changed. */
      onWaiting: () => void;
      log: Log;
    },
  ) {
    // One that isn't there any more will never go out; without network or a sign-in nothing does.
    this.outbox = new Outbox(join(deps.profile, "github", "outbox.json"), deps.onWaiting, (err) =>
      err instanceof NotThere ? "refused" : "stop",
    );
  }

  /** Reads what the last launch kept. */
  async load(): Promise<void> {
    await this.outbox.load().catch((err: unknown) => this.deps.log.error("reading github/outbox.json", err));
  }

  /** What you approved while offline, in the order it goes out. Throws why when what waited before this launch is lost. */
  waiting(): readonly Unsent[] {
    if (this.outbox.lost) throw this.outbox.lost;
    return this.outbox.waiting();
  }

  has(key: string): boolean {
    return this.outbox.waiting().some((w) => w.key === key);
  }

  drop(key: string): Promise<void> {
    return this.outbox.remove(key);
  }

  /** Sends one that was held, now that you were told how the issue has changed. */
  async sendHeld(key: string): Promise<void> {
    await this.outbox.release(key);
    this.goOut();
  }

  /** Sends what waits, as after each read that worked: then there is network. */
  goOut(): void {
    const { gitHub, log } = this.deps;
    // Nobody is named once you stop using GitHub, and then nothing goes out.
    if (this.outbox.waiting().length === 0 || gitHub.login() === null) return;
    const go = async () => {
      // Asked anew: the GitHub CLI may be signed in as someone else since, who approved none of it. It is kept for the
      // one who did, since the CLI switches between accounts in a moment.
      const { login } = await gitHub.account();
      if (!this.outbox.isFor(login)) throw new Error(this.isOf(login));
      await this.outbox.goOut(
        login,
        (key) => gitHub.issue(key),
        async (one) =>
          "comment" in one.approved
            ? this.commentNow(one, one.approved.comment)
            : this.leftOf(one.approved.change, await this.changeNow(one, one.approved.change)),
      );
    };
    go().catch((err: unknown) => log.warn(`github: what waits to go out still does: ${String(err)}`));
  }

  /** The statuses an issue you opened can go to, and the one it is in. */
  states(key: WorkItemKey): StateChoice[] {
    const item = this.item(key);
    // The next change goes out after those that wait, so it starts where they end.
    const state = this.outbox.stateAfter(key) ?? item.state;
    return state === item.state ? item.goes : item.goes.filter(({ name }) => name !== item.state);
  }

  comment(key: WorkItemKey, reply: ReplyTo): Promise<Sent | Waits> {
    return this.sendOrWait(key, { comment: reply }, () => this.commentNow(key, reply));
  }

  change(key: WorkItemKey, change: Move | Edit | Give): Promise<Moved | Waits> {
    return this.sendOrWait(key, { change }, () => this.changeNow(key, change));
  }

  private isOf(login: string): string {
    const who = this.outbox.account;
    return `What ${who} approved without network still waits, and GitHub is used as ${login} now. Sign in as ${who} with gh auth switch, or remove what waits.`;
  }

  /** What is left to send of a change that was made without its comment. */
  private leftOf({ comment }: Move | Edit | Give, sent: Awaited<ReturnType<IssueWrites["changeNow"]>>) {
    if (!sent.made || !comment) return sent;
    return { ...sent, ...sent.made, left: { comment: { ...comment, draft: randomUUID() } } };
  }

  private item(key: WorkItemKey) {
    const known = this.deps.gitHub.knownIssue(key);
    if (!known) throw new Error(`#${key.id} isn't open`);
    return known.item;
  }

  /** Sends what you approved, after what waits for the same issue, and without network keeps it until there is one. */
  private async sendOrWait<T>(key: WorkItemKey, approved: Approved, send: () => Promise<T>): Promise<T | Waits> {
    const item = this.item(key);
    const login = this.deps.gitHub.login();
    if (login === null) throw new Error("GitHub hasn't said who you are yet. Try again in a moment.");
    if (!this.outbox.isFor(login)) throw new Error(this.isOf(login));
    const rev = "change" in approved ? approved.change.rev : item.rev;
    const one = { ...key, key: randomUUID(), title: item.title, rev, approved, seen: seenOf(item) };
    const waits = (): Waits => {
      this.deps.log.info(`github: a change to ${nameOf(key)} waits to go out`);
      return { state: "waits" };
    };
    if (this.outbox.isNext(key)) {
      await this.outbox.add(login, one);
      this.goOut();
      return waits();
    }
    if (this.outbox.isSending(key)) throw new Error(`A change is already on its way to #${key.id}`);
    // On disk first, so one that MoonVane quits under is said to be unsure.
    await this.outbox.addGoing(login, one);
    try {
      const sent = await send();
      await this.outbox.finishGoing(one.key);
      return sent;
    } catch (err) {
      if (!(err instanceof Offline)) {
        await this.outbox.finishGoing(one.key);
        throw err;
      }
      await this.outbox.keepWaiting(one.key);
      return waits();
    }
  }

  // A write to GitHub: only your Send on the sheet that shows the comment leads here (decision 0059).
  private async commentNow(key: WorkItemKey, { draft, text }: ReplyTo): Promise<Sent & { rev?: number }> {
    const already = this.arrived.get(draft);
    if (already !== undefined) return { state: already === text ? "sent" : "arrived" };
    const before = this.unsure.get(draft) ?? null;
    const sent = await this.deps.gitHub.comment(key, text, before).catch((err: unknown) => {
      // Nothing went out now, but an earlier try may still have arrived.
      if (!before || err instanceof Offline) throw err;
      return { state: "unsure" as const, error: reason(err), before };
    });
    if (sent.state === "unsure") this.unsure.set(draft, sent.before);
    // One refused now may still have arrived earlier.
    else if (sent.state !== "refused") {
      this.unsure.delete(draft);
      this.arrived.set(draft, sent.state === "sent" ? text : "");
    }
    this.told(key, "comment", sent);
    return sent;
  }

  // A write to GitHub: only your Send on the sheet that shows the change leads here (decision 0059).
  private async changeNow(
    key: WorkItemKey,
    change: Move | Edit | Give,
  ): Promise<Moved & Pick<Changed, "made"> & { rev?: number }> {
    const before = this.tries.get(nameOf(key)) ?? [];
    const { tries, ...sent } = await this.deps.gitHub.change(key, change, before).catch((err: unknown): Changed => {
      if (before.length === 0 || err instanceof Offline) throw err;
      return { state: "unsure", error: reason(err), tries: before };
    });
    if (tries.length > 0) this.tries.set(nameOf(key), tries);
    else this.tries.delete(nameOf(key));
    this.told(
      key,
      change.what === "assigned" ? "change of who has it" : `change of the ${change.what}`,
      sent,
      sent.made !== undefined,
    );
    if (sent.state === "refused") return { ...sent, asks: [] };
    if (sent.state === "unsure") return { ...sent, tries: [] };
    return sent;
  }

  private told(key: WorkItemKey, what: string, sent: { state: string; error?: string }, made = false): void {
    const { gitHub, log } = this.deps;
    const says = `github: a ${what} on ${nameOf(key)} is ${sent.state}`;
    if (sent.error === undefined) log.info(says);
    else log.warn(`${says}: ${sent.error}`);
    // It stands elsewhere among your work now, and what you answered no longer waits for you.
    if (sent.state === "sent" || made) gitHub.readNow();
  }
}
