// The last turns of the sessions that phones show (decision 1651), by their links: a session tells it only while one
// does.

import type { FollowMsg, HostMsg, LatestTurn } from "@moonvane/core/protocol";

export class PhoneFollows {
  /** The sessions followed, each with the last turn it told. */
  private followed = new Map<string, LatestTurn | null>();

  constructor(
    private send: (session: string, msg: FollowMsg) => unknown,
    private changed: () => void,
  ) {}

  latest(session: string): LatestTurn | null {
    return this.followed.get(session) ?? null;
  }

  /** Phones show these sessions now, and no others. */
  want(sessions: ReadonlySet<string>): void {
    for (const id of this.followed.keys()) {
      if (sessions.has(id)) continue;
      this.followed.delete(id);
      this.send(id, { type: "follow", on: false });
    }
    for (const id of sessions) {
      if (this.followed.has(id)) continue;
      this.followed.set(id, null);
      this.send(id, { type: "follow", on: true });
    }
  }

  heard(session: string, msg: HostMsg): void {
    if (!this.followed.has(session)) return;
    // Started again, its new process doesn't know that it is followed.
    if (msg.type === "ready") this.send(session, { type: "follow", on: true });
    if (msg.type !== "latest") return;
    this.followed.set(session, msg.turn);
    this.changed();
  }
}
