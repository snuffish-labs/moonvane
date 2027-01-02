// What MoonVane takes from its line to a server, which can be of another build: each word whole, or the line ends.
import { Duplex } from "node:stream";
import { expect, it } from "vitest";
import { END, type HostLine, hostLines } from "../../src/runtime/host-line.js";

/** What the other end hears of `word`. */
function hears(word: unknown): HostLine[] {
  const stream = new Duplex({ read: () => undefined, write: (_chunk, _encoding, done) => done() });
  stream.on("error", () => undefined);
  const heard: HostLine[] = [];
  hostLines(stream, (line) => heard.push(line));
  stream.emit("data", Buffer.from(`${JSON.stringify({ to: "host", word })}\n`));
  return heard;
}
const takes = (word: unknown) => expect(hears(word)).toEqual([{ to: "host", word }]);

const SESSION = {
  ...{ id: "1", name: "Fix the cart", folder: "/r", repository: "/repos/acme/api", state: "idle", since: 1 },
  ...{ place: { id: "p", name: "acme/api" }, onlyHere: { commits: 1, files: 0 } },
};
const NEWS = {
  ...{ type: "server", name: "north", since: 1, paused: false, sessions: [SESSION], reviews: true },
  ...{ limits: { atOnce: 3, hours: 8, plan: 80 }, repositories: [{ name: "acme/api", place: "p" }] },
};

it("takes a server's news with the repositories it trusts, and from an older one without them", () => {
  takes({ ...NEWS, trusted: ["acme/api"] });
  takes(NEWS);
  expect(hears({ ...NEWS, trusted: ["acme/api", 1] })).toEqual([
    { to: "host", word: { ...NEWS, trusted: ["acme/api"] } },
  ]);
});

it("ends the line at news whose sessions or repositories can't be read", () => {
  expect(hears({ ...NEWS, sessions: [{ ...SESSION, state: "lost" }] })).toEqual([END]);
  expect(hears({ ...NEWS, repositories: [{ name: "acme/api" }] })).toEqual([END]);
});

it("takes an ask to forget a repository, and what a server answers", () => {
  takes({ type: "ask", nth: 1, ask: { word: "forget", repository: "acme/api" } });
  takes({ type: "ask", nth: 2, ask: { word: "provider", provider: "antigravity" } });
  const signedIn = { state: "in" };
  const about = {
    accounts: { claude: signedIn, antigravity: signedIn, github: signedIn, azure: signedIn, commits: signedIn },
    version: { mine: "0.41", newest: "0.42" },
    restarts: 0,
  };
  const deletes = { repository: "acme/api", left: [], done: true };
  takes({ type: "answer", nth: 1, answer: { started: null, about, deletes } });
  // An older server omits `antigravity`; fill it as missing so the line stays open.
  const olderAbout = {
    ...about,
    accounts: { claude: signedIn, github: signedIn, azure: signedIn, commits: signedIn },
  };
  expect(hears({ type: "answer", nth: 1, answer: { started: null, about: olderAbout } })).toEqual([
    {
      to: "host",
      word: {
        type: "answer",
        nth: 1,
        answer: {
          started: null,
          about: { ...about, accounts: { ...about.accounts, antigravity: { state: "missing" } } },
        },
      },
    },
  ]);
  takes({ type: "answer", nth: 2, answer: { error: "acme/api isn't trusted." } });
  expect(hears({ type: "ask", nth: 1, ask: { word: "forget" } })).toEqual([END]);
  expect(hears({ type: "answer", nth: 1, answer: {} })).toEqual([END]);
});
