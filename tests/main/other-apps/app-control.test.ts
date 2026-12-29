import { connect, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import { AppControl } from "../../../src/main/other-apps/app-control.js";

type Request = { ask: number; do: string } & Record<string, unknown>;
type Say = (request: Request, socket: Socket) => unknown;

const path = "/System/Applications/Calculator.app";

/** App Control as it is on a Mac, but for what it does there: `say` gives what it answers, or throws. */
function setUp(say: Say, patience?: number) {
  const asked: Request[] = [];
  let starts = 0;
  const open = async (_app: string, at: string) => {
    starts += 1;
    const socket = connect(at);
    createInterface(socket).on("line", (line) => {
      const request = JSON.parse(line) as Request;
      asked.push(request);
      try {
        const ok = say(request, socket);
        if (ok !== undefined) socket.write(`${JSON.stringify({ ask: request.ask, ok })}\n`);
      } catch (err) {
        socket.write(`${JSON.stringify({ ask: request.ask, error: (err as Error).message })}\n`);
      }
    });
  };
  return { control: new AppControl("App Control.app", open, patience), open, asked, starts: () => starts };
}

it("starts once, and gives each ask its own answer", async () => {
  const { control, asked, starts } = setUp(({ what }) => [{ id: what }]);
  const [one, two] = await Promise.all([control.find("Calculator"), control.find("Notes")]);
  expect([one[0]?.id, two[0]?.id]).toEqual(["Calculator", "Notes"]);
  await control.click(path, { look: 1, on: 3, name: "7" });
  expect(asked.at(-1)).toMatchObject({ do: "click", path, look: 1, on: 3, name: "7" });
  expect(starts()).toBe(1);
});

it("says why the app didn't do it", async () => {
  const { control } = setUp(() => {
    throw new Error('[3] is "8" now.');
  });
  await expect(control.click(path, { look: 1, on: 3, name: "7" })).rejects.toThrow('[3] is "8" now.');
});

it("types in pieces, and none after the user stopped Claude", async () => {
  const stop = new AbortController();
  const { control, asked } = setUp(() => {
    if (asked.length === 2) stop.abort(new Error("stopped"));
    return true;
  });
  await expect(control.type(path, "å".repeat(60), stop.signal)).rejects.toThrow("stopped");
  expect(asked.map(({ text }) => text)).toEqual(["å".repeat(20), "å".repeat(20)]);
});

it("fails what waits when App Control quits, and starts it again for the next", async () => {
  const { control, starts } = setUp((_request, socket) => {
    if (starts() > 1) return [];
    socket.destroy();
    return undefined;
  });
  await expect(control.find("Notes")).rejects.toThrow("has quit");
  await expect(control.find("Notes")).resolves.toEqual([]);
  expect(starts()).toBe(2);
});

it("gives up on one that hangs", async () => {
  const { control } = setUp(() => undefined, 100);
  await expect(control.find("Notes")).rejects.toThrow("doesn't answer");
});

it("says so when it doesn't start, and tries again", async () => {
  let there = false;
  const { open } = setUp(() => []);
  const control = new AppControl("App Control.app", async (app, at) => {
    if (!there) throw new Error("Unable to find application");
    await open(app, at);
  });
  await expect(control.find("Notes")).rejects.toThrow("didn't start");
  there = true;
  await expect(control.find("Notes")).resolves.toEqual([]);
});

it("fails at once, and starts anew, when App Control quits as it comes", async () => {
  let refuses = true;
  const { open } = setUp(() => []);
  const control = new AppControl("App Control.app", async (app, at) => {
    if (!refuses) return open(app, at);
    const socket = connect(at, () => socket.destroy());
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  await expect(control.find("Notes")).rejects.toThrow("has quit");
  refuses = false;
  await expect(control.find("Notes")).resolves.toEqual([]);
});

it("starts anew after macOS said no, since a permission counts only from the next start", async () => {
  const { control, starts } = setUp(({ do: what }) =>
    what === "allowed" ? { accessibility: starts() > 1, recording: true } : [],
  );
  expect(await control.allows()).toEqual({ accessibility: false, recording: true });
  expect(await control.allows()).toEqual({ accessibility: true, recording: true });
  await control.find("Notes");
  expect(starts()).toBe(2);
});

it("keeps a request on one line where its text has other line ends", async () => {
  const lines: string[] = [];
  const control = new AppControl("App Control.app", async (_app, at) => {
    const socket = connect(at);
    socket.on("data", (data) => {
      lines.push(data.toString());
      socket.write(`{"ask":${lines.length},"ok":true}\n`);
    });
  });
  await control.type(path, "one\u2028two\u0085", new AbortController().signal);
  expect(lines).toEqual([expect.stringContaining("one\\u2028two\\u0085")]);
});
