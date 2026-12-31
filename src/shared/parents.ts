// Which session another stands under in the sidebar: the coordinator that started it, or the session it was started
// from. Main keeps the workspaces by it and the window draws the rows by it. No Electron import.

type Started = { id: string; startedBy?: string; childOf?: string };

/**
 * The session each one stands under, by their ids. The session of a plan's newest phase stands for those of the phases
 * before it, which `phasesBefore` lists and which have no row: what one of them started is under it.
 */
export function parentsOf(
  sessions: readonly Started[],
  phasesBefore: (session: string) => readonly string[],
): ReadonlyMap<string, string> {
  const before = new Map(sessions.map(({ id }) => [id, phasesBefore(id)]));
  const earlier = new Set([...before.values()].flat());
  const newest = new Map(
    [...before].flatMap(([id, phases]) => (earlier.has(id) ? [] : phases.map((phase) => [phase, id] as const))),
  );
  const own = new Map(sessions.map(({ id, startedBy, childOf }) => [id, startedBy ?? childOf]));
  const parents = new Map<string, string>();
  for (const [id, phases] of before) {
    const over = [id, ...phases].flatMap((s) => own.get(s) ?? []).map((by) => newest.get(by) ?? by);
    // One started from a session under an earlier phase of a plan can run a later one: it has no session over it then.
    const by = over.find((s) => topOf(s, parents) !== id);
    if (by !== undefined) parents.set(id, by);
  }
  return parents;
}

/** The one over `session` that stands under no other: itself when it does. */
export function topOf(session: string, parents: ReadonlyMap<string, string>): string {
  const by = parents.get(session);
  return by === undefined ? session : topOf(by, parents);
}
