// The page of a server's sessions for your phones, from the server itself (decision 1651): what a phone sees and does is
// what MoonVane gives one on your own computer, made here from what the host's sessions say.

import { basename, join } from "node:path";
import type { Doing, FollowMsg, HostMsg, RunningTask, WriteMsg } from "@moonvane/core/protocol";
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
import type { PhoneState } from "../shared/phone.js";
import { DEFAULT_SETTINGS } from "../shared/settings.js";

const PAUSED = "The server is paused, so Claude can't take a message until you resume it there.";
const NO_ADDRESS = "Tailscale doesn't bring your phone to MoonVane yet. `moonvane --remote-control pair` asks it to.";

/** How long what waits has to be answered where MoonVane shows it, before a phone hears of it. */
const SEEN_MS = 60_000;

/** What a session says of itself that its row doesn't have, or has later. */
type Says = { folder: string; works: boolean; doing: Doing | null; background: RunningTask[] };

const NOTHING_YET = { works: false, doing: null, background: [] };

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
}: {
  state: string;
  webDist: string;
  listens: number | { fd: number };
  tailscale: Pick<Tailscale, "state" | "looks">;
}): Promise<ControlOpts["phones"]> {
  const failed = (what: string) => (err: unknown) => {
    process.stderr.write(`moonvane: ${what}: ${err instanceof Error ? err.message : String(err)}\n`);
  };
  // Nothing of the host's hears of a phone that pairs or is seen: whoever asks gets them as they are.
  const phones = new Phones(join(state, "phones.json"), () => undefined);
  await phones.load().catch(failed("can't read the paired phones, so none can come"));
  const pushes = new PhonePushes(
    join(state, "phone-push.json"),
    phones,
    failed("can't send your phone a notification"),
  );
  let tellBy = (_link: string, _msg: FollowMsg | WriteMsg): void => undefined;
  let changed = (): void => undefined;
  const messages = new PhoneMessages(join(state, "phone-messages.json"), {
    send: (link, msg) => tellBy(link, msg),
    changed: () => changed(),
    onError: failed("can't keep what you wrote on your phone"),
  });
  await messages.load().catch(failed("can't read what you wrote on your phone"));

  return ({ tell, isShown }: ForPhones): PhoneSide => {
    const says = new Map<string, Says>();
    let status: ServerStatus = { since: 0, paused: false, sessions: [] };
    const rowOf = (id: string) => status.sessions.find((row) => row.id === id);
    const nameOf = (id: string) => rowOf(id)?.name ?? basename(says.get(id)?.folder ?? "");
    const sessions = () => [...says].map(([id, its]) => infoOf(id, its, rowOf(id)));
    const byLink = (link: string) => sessions().find((one) => one.link === link);
    const linkOf = (id: string) => `${id} ${says.get(id)?.folder}`;
    tellBy = (link, msg) => {
      const info = byLink(link);
      if (info) tell(info.id, msg);
    };

    const pushSoon = ({ sessionId, card, since }: Waiting) => {
      const still = () => needsYou.waiting.some((one) => one.sessionId === sessionId && one.card.id === card.id);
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
      ...{ webDist, listens, port: PHONE_PORT },
      page: {
        shown: (at) =>
          phoneShownOf(at, {
            cards: needsYou.listed,
            answered: needsYou.answered,
            entries: [],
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
            if (status.paused) return PAUSED;
            messages.write(link, text, new Set(sessions().flatMap((one) => one.link ?? [])));
            return null;
          },
        }),
        pushKey: () => pushes.key(),
        onOpen: (links) => follows.want(links),
      },
      onChange: () => undefined,
      onError: (what, err) => failed(what)(err),
    });
    changed = () => link.listChanged();
    // With no phone there is nothing to look for. Once one is asked for, it stays open until the host starts again.
    const opened = phones.list().length > 0 ? link.turn(true) : Promise.resolve();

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
        status = now;
        changed();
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
