// The page of a server's sessions for your phones, from the server itself (decision 1651): what a phone sees and does is
// what MoonVane gives one on your own computer, made here from what the host's sessions say.

import { hostname } from "node:os";
import { basename, join } from "node:path";
import { claudePath } from "@moonvane/core/env";
import type { Doing, FollowMsg, HostMsg, ProviderId, RunningTask, WriteMsg } from "@moonvane/core/protocol";
import type {
  ControlOpts,
  ForPhones,
  PhoneSide,
  ServerPhones,
  ServerSession,
  ServerStatus,
} from "@moonvane/core/server-control";
import { NeedsYou } from "../main/needs-you/needs-you.js";
import { PhoneFollows } from "../main/phone/phone-follows.js";
import { PHONE_PORT, PhoneLink } from "../main/phone/phone-link.js";
import { phoneShownOf, takesMessages } from "../main/phone/phone-list.js";
import { PhoneMessages } from "../main/phone/phone-messages.js";
import { PhonePushes } from "../main/phone/phone-pushes.js";
import { NOT_RUNNING, phoneSends } from "../main/phone/phone-sends.js";
import { Phones } from "../main/phone/phones.js";
import type { Tailscale } from "../main/phone/tailscale.js";
import type { SessionInfo } from "../main/sessions/sessions.js";
import type { Waiting } from "../shared/cards.js";
import { computerOf, type PhoneState } from "../shared/phone.js";
import { DEFAULT_SETTINGS } from "../shared/settings.js";
import { restarts } from "./about.js";
import { antigravityAccount, claudeAccount } from "./accounts.js";
import { ALERT_CHECK_MS, type AlertSources, diskAt, endedWorktreesIn, ServerAlertWatcher } from "./server-alerts.js";

const PAUSED = "The server is paused, so sessions can't take a message until you resume it there.";
const NO_ADDRESS = "Tailscale doesn't bring your phone to MoonVane yet. `moonvane --remote-control pair` asks it to.";

/** How long what waits has to be answered where MoonVane shows it, before a phone hears of it. */
const SEEN_MS = 60_000;

/** What a session says of itself that its row doesn't have, or has later. */
type Says = { folder: string; works: boolean; doing: Doing | null; background: RunningTask[] };

const NOTHING_YET = { works: false, doing: null, background: [] };

function providerCounts(rows: readonly ServerSession[]): Partial<Record<ProviderId, number>> {
  const counts: Partial<Record<ProviderId, number>> = {};
  for (const row of rows) {
    if (row.state === "ended") continue;
    const id = row.provider ?? "claude";
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

function infoOf(id: string, { folder, background }: Says, row: ServerSession | undefined): SessionInfo {
  const at = row?.since ?? Date.now();
  return {
    ...{ id, cwd: folder, link: `${id} ${folder}`, startedAt: at, activeAt: at },
    state: row?.state === "ended" ? "stopped" : "running",
    ...(background.length > 0 && { background }),
    ...(row?.state === "done" && { done: true }),
  };
}

function wayOf({ tailscale, address }: PhoneState): ServerPhones["way"] {
  if (address.state === "works") return { host: address.host };
  if (address.state === "failed") return { why: address.why };
  if (tailscale === "missing") return { why: "Tailscale isn't installed on this server." };
  return { why: "Tailscale isn't running on this server." };
}

/**
 * `state`: the folder where the service keeps what is its own. `listens`: the port's socket, which systemd has open.
 * `tailscale` only tells: root gives the server its address, since the sessions' user could else send it elsewhere.
 */
export async function phonesHere({
  state,
  webDist,
  listens,
  tailscale,
  alerts: alertOpts,
}: {
  state: string;
  webDist: string;
  listens: number | { fd: number };
  tailscale: Pick<Tailscale, "state" | "looks">;
  alerts?: Partial<AlertSources>;
}): Promise<ControlOpts["phones"]> {
  const failed = (what: string) => (err: unknown) => {
    process.stderr.write(`moonvane: ${what}: ${err instanceof Error ? err.message : String(err)}\n`);
  };
  let seen = (): void => undefined;
  const phones = new Phones(join(state, "phones.json"), () => seen());
  await phones.load().catch(failed("can't read the paired phones, so none can come"));
  const pushes = new PhonePushes(
    join(state, "phone-push.json"),
    phones,
    failed("can't send your phone a notification"),
  );
  const watcher = new ServerAlertWatcher(
    join(state, "phone-alerts.json"),
    {
      disk: alertOpts?.disk ?? (() => diskAt(state)),
      endedWorktrees: alertOpts?.endedWorktrees ?? ((active) => endedWorktreesIn(state, active)),
      providers:
        alertOpts?.providers ??
        (async () => {
          const [claude, antigravity] = await Promise.all([claudeAccount(claudePath()), antigravityAccount()]);
          return { claude, antigravity };
        }),
      restarts: alertOpts?.restarts ?? restarts,
    },
    (what, err) => failed(what)(err),
  );
  await watcher.load().catch(failed("can't read which server alerts were put away"));
  let tellBy = (_link: string, _msg: FollowMsg | WriteMsg): void => undefined;
  let changed = (): void => undefined;
  const messages = new PhoneMessages(join(state, "phone-messages.json"), {
    send: (link, msg) => tellBy(link, msg),
    changed: () => changed(),
    onError: failed("can't keep what you wrote on your phone"),
  });
  await messages.load().catch(failed("can't read what you wrote on your phone"));

  return ({ tell, isShown, seen: isSeen, alerts: phoneAlerts }: ForPhones): PhoneSide => {
    const says = new Map<string, Says>();
    let paused = false;
    let rows: ServerStatus["sessions"] = [];
    const rowOf = (id: string) => rows.find((row) => row.id === id);
    const nameOf = (id: string) => rowOf(id)?.name ?? basename(says.get(id)?.folder ?? "");
    const sessions = () => [...says].map(([id, its]) => infoOf(id, its, rowOf(id)));
    const byLink = (link: string) => sessions().find((one) => one.link === link);
    const linkOf = (id: string) => `${id} ${says.get(id)?.folder}`;
    tellBy = (link, msg) => {
      const info = byLink(link);
      if (info) tell(info.id, msg);
    };

    const pushSoon = ({ sessionId, card, since }: Waiting) => {
      if (!phoneAlerts().sessions) return;
      const still = () =>
        phoneAlerts().sessions &&
        needsYou.waiting.some((one) => one.sessionId === sessionId && one.card.id === card.id);
      const push = () => {
        if (still()) void pushes.tell(nameOf(sessionId), { session: linkOf(sessionId), card: card.id, entry: card.id });
      };
      if (isShown()) setTimeout(push, since + SEEN_MS - Date.now()).unref();
      else push();
    };
    const needsYou: NeedsYou = new NeedsYou(
      {
        changed: (_waiting, opened) => {
          for (const one of opened) pushSoon(one);
          changed();
        },
        earlierChanged: () => undefined,
        unsent: () => undefined,
      },
      (id, msg) => {
        tell(id, msg);
        return true;
      },
      () => ({ outboxMs: DEFAULT_SETTINGS.undoWindow * 1000, screens: true, order: DEFAULT_SETTINGS.queueOrder }),
      null,
    );
    const follows = new PhoneFollows(tellBy, () => changed());

    const link = new PhoneLink({
      phones,
      tailscale: {
        state: () => tailscale.state(),
        serve: async (host, port) => {
          const goes = await tailscale.looks(host, port);
          return goes.state === "free" ? { state: "failed", why: NO_ADDRESS } : goes;
        },
        stop: async () => undefined,
      },
      ...{ webDist, listens, port: PHONE_PORT, from: "server" },
      page: {
        shown: (at) =>
          phoneShownOf(at, {
            cards: needsYou.listed,
            answered: needsYou.answered,
            entries: [],
            notices: watcher.notices(serverName()),
            sessions: sessions(),
            nameOf,
            working: (id) => says.get(id)?.works === true,
            doing: new Map([...says].flatMap(([id, { doing }]) => (doing ? [[id, doing]] : []))),
            latest: (link) => follows.latest(link),
            unread: (link) => messages.waiting(link),
          }),
        sends: phoneSends({
          needsYou,
          sessionOf: (link) => byLink(link)?.id ?? null,
          write: (link, text) => {
            const info = byLink(link);
            if (!info || !takesMessages(info)) return NOT_RUNNING;
            if (paused) return PAUSED;
            messages.write(link, text, new Set(sessions().flatMap((one) => one.link ?? [])));
            return null;
          },
          dismiss: (card) => {
            const why = watcher.dismiss(card);
            if (why === null) changed();
            return why;
          },
        }),
        pushKey: () => pushes.key(),
        onOpen: (links) => follows.want(links),
      },
      onChange: () => undefined,
      onError: (what, err) => failed(what)(err),
    });
    const serverName = () => {
      const { address } = link.state();
      return address.state === "works" ? computerOf(address.host) : hostname();
    };
    let lastCheckedAt = 0;
    const checkAlerts = async (force = false) => {
      const now = Date.now();
      if (!force && lastCheckedAt > 0 && now - lastCheckedAt < ALERT_CHECK_MS) return;
      lastCheckedAt = now;
      const name = serverName();
      const { changed: listChanged, opened: newly } = await watcher.check(
        name,
        sessions().map(({ cwd }) => cwd),
        providerCounts(rows),
      );
      if (phoneAlerts().server) {
        for (const notice of newly) {
          void pushes.tell(name, { session: null, card: notice.id, entry: `${notice.id}-${notice.at}` });
        }
      }
      if (listChanged) changed();
    };
    const runChecks = (force = false) =>
      checkAlerts(force).catch(failed("can't check whether the server itself needs you"));
    seen = () => {
      isSeen();
      if (lastCheckedAt === 0) void runChecks(true);
    };
    changed = () => link.listChanged();
    // With no phone there is nothing to look for. Once one is asked for, it stays open until the host starts again.
    const opened = phones.list().length > 0 ? link.turn(true).then(() => runChecks(true)) : Promise.resolve();

    return {
      heard(id, its) {
        if (its === null) {
          needsYou.onSessionEnded(id);
          says.delete(id);
          return changed();
        }
        const { folder, msg } = its;
        const before = says.get(id) ?? { folder, ...NOTHING_YET };
        says.set(id, msg ? { ...before, ...saidIn(msg) } : before);
        if (!msg) return;
        needsYou.onHostMessage(id, msg);
        follows.heard(linkOf(id), msg);
        messages.heard(linkOf(id), msg);
        changed();
      },
      are(now) {
        ({ paused, sessions: rows } = now);
        changed();
      },
      tick() {
        if (phones.list().length > 0) void runChecks();
      },
      async asks(ask) {
        await opened;
        if (ask.word === "unpair") await link.remove(ask.phone);
        // The link looks again by itself, and a code needs the address as it is now.
        if (ask.word === "pair") await link.turn(true);
        const isReached = link.state().address.state === "works";
        // Whoever asked hears why not.
        if (ask.word === "pair" && isReached) link.offer();
        const now = link.state();
        return { way: wayOf(now), code: now.code, phones: now.phones, app: isShown() };
      },
    };
  };
}

/** What `msg` changes of what a session says of itself. */
function saidIn(msg: HostMsg): Partial<Says> {
  if (msg.type === "ready") return NOTHING_YET;
  if (msg.type === "turn" || msg.type === "idle") return { works: msg.type === "turn" };
  if (msg.type === "doing") return { doing: msg.call };
  return msg.type === "background" ? { background: msg.tasks } : {};
}
