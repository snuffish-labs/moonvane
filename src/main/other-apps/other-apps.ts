// The other apps that sessions use (plan CU2): each call goes through the guard, and the window sees what is done.

import type { HostMsg, OtherApp } from "@moonvane/core/protocol";
import type { OtherAppShown, PicturePart } from "../../shared/other-app.js";
import type { AppGuard } from "./guard.js";

/** What Claude does in a call, as the window says it after its name, and where. */
interface Act {
  act: string;
  at?: PicturePart;
  /** The part of what shows, where that is in words. */
  on?: number;
}

/** The app's window as it is now: a picture, or what it holds in words. */
type Seen = Pick<OtherAppShown, "picture"> | Required<Pick<OtherAppShown, "read" | "live">>;

export class OtherApps {
  private readonly shown = new Map<string, OtherAppShown>();
  /** The call whose act shows in each session: another that ends meanwhile, such as a subagent's, leaves it. */
  private readonly showing = new Map<string, Act>();

  constructor(
    private readonly guard: AppGuard,
    private readonly tell: (session: string, shown: OtherAppShown | null) => void,
  ) {}

  /** The app Claude used last in the session; null when it used none, or you closed it. */
  of(session: string): OtherAppShown | null {
    return this.shown.get(session) ?? null;
  }

  /** Does `work` in an app, once the guard lets it. `see` shows the app's window as it is then. */
  async use<T>(
    session: string,
    app: OtherApp,
    doing: Act,
    work: (signal: AbortSignal, see: (seen: Seen) => void) => Promise<T>,
  ): Promise<T> {
    return this.guard.use(session, app, async (signal) => {
      const before = this.of(session);
      const seen = before?.app.id === app.id ? before : { picture: null };
      this.showing.set(session, doing);
      const now = { act: doing.act, at: doing.at ?? null, on: doing.on ?? null, using: true };
      this.show(session, { ...seen, app, ...now });
      try {
        // What is seen of an app that Claude has left meanwhile isn't of the one that shows. A part's number is for the
        // words before these.
        return await work(
          signal,
          (its) => this.of(session)?.app.id === app.id && this.change(session, { ...its, on: null }),
        );
      } finally {
        if (this.showing.get(session) === doing) this.change(session, { act: null, at: null, on: null });
      }
    });
  }

  /** Shows a live picture of the app that shows, or that there is none any more. */
  live(session: string, { id }: OtherApp, live: string | null): void {
    if (this.of(session)?.app.id === id) this.change(session, { live });
  }

  /** Follows the session's turns: `work` is also said where one goes on from a stopped one without a pause. */
  heard(session: string, { type }: HostMsg): void {
    if (type === "interrupted") this.guard.stop(session);
    if (type === "idle") this.rest(session);
    if ((type === "turn" || type === "work") && this.guard.begin(session)) this.unused(session);
  }

  /** The user pressed Stop beside the app. */
  end(session: string): void {
    this.guard.end(session);
  }

  /** The session's turn is over, or its process is. */
  rest(session: string): void {
    this.guard.rest(session);
    this.unused(session);
  }

  /** You closed what shows. The app itself stays open, and is still allowed. */
  close(session: string): void {
    if (this.of(session)?.using) throw new Error("Claude still uses the app. Stop it first.");
    if (this.shown.delete(session)) this.tell(session, null);
  }

  /** Lets go of each session that is gone. */
  prune(open: ReadonlySet<string>): void {
    this.guard.prune(open);
    for (const session of [...this.shown.keys()]) {
      if (open.has(session)) continue;
      this.shown.delete(session);
      this.showing.delete(session);
    }
  }

  private unused(session: string): void {
    if (this.of(session)?.using) this.change(session, { using: false });
  }

  private change(session: string, now: Partial<OtherAppShown>): void {
    const shown = this.of(session);
    if (shown) this.show(session, { ...shown, ...now });
  }

  private show(session: string, shown: OtherAppShown): void {
    this.shown.set(session, shown);
    this.tell(session, shown);
  }
}
