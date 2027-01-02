// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { ServerState } from "../../../src/main/server/server-sessions.js";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { onGitHub } from "../../../src/shared/place.js";

afterEach(cleanup);

const WEB = onGitHub("acme", "shop-web");
const NORTH: ServerState = {
  ...{ address: "sam@north", name: "north", reached: true, paused: false, lost: null },
  ...{ since: 0, limits: null, trusted: [], sessions: [] },
  repositories: [{ name: "acme/shop-web", place: WEB.id }],
};
const FOLDER: SessionFolder = {
  ...{ branch: "main", uncommitted: 2, files: ["a.ts", "b.ts"], earlier: 0, last: null, repository: WEB },
  cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 1 } },
};

const Held = (props: Omit<HomeProps, "draft">) => <Home {...props} draft={useHomeDraft()} />;

async function home(state: ServerState | null = NORTH, folder: SessionFolder | Promise<SessionFolder> = FOLDER) {
  const onStart = vi.fn(async () => undefined);
  const there = vi.fn(async (_at: object, _task: string) => undefined);
  const none = async () => undefined;
  const props: Omit<HomeProps, "draft"> = {
    ...{ mac: true, lastFolder: "/code/shop-web", recent: [], defaultModel: "Opus 5.6 · high", covered: false },
    ...{ busy: [], earlyStart: { set: () => undefined, onChange: () => () => undefined } },
    ...{ pickFolder: async () => null, readFolder: async () => folder, readFiles: async () => [] },
    ...{ onStart, onSchedule: async () => null, onOpenCloud: none, openPlans: async () => [], onRunPlan: none },
    ...{ onNewPlan: () => undefined, onReview: none, onContinue: none, onResume: () => undefined },
    onLibrary: () => undefined,
  };
  const held = (now: ServerState | null) => (
    <Held {...props} server={now ? { state: now, onStart: there } : undefined} />
  );
  const view = render(held(state));
  await act(async () => undefined);
  return { onStart, there, is: (now: ServerState | null) => view.rerender(held(now)) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const write = (value: string) => fireEvent.change(box(), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const send = () => act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
const alert = async () => (await screen.findByRole("alert")).textContent;
const note = () => [...document.querySelectorAll(".kd-home-note p, p.kd-home-note")].map((p) => p.textContent);
async function where() {
  fireEvent.click(button(/^Where it runs/));
  await screen.findByRole("menuitem", { name: /^Coordinate/ });
  return screen.getByRole("menu", { name: "Where it runs" });
}
const rows = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .map((row) => row.textContent)
    .filter((text) => /north|cloud/.test(text));
const press = (menu: HTMLElement, key: string) => act(async () => void fireEvent.keyDown(menu, { key }));

it("starts a session on your server with the task, mode and model, and says what of the folder it won't have", async () => {
  const { onStart, there } = await home();
  write("Fix the cart total");
  const menu = await where();
  expect(rows(menu)).toEqual([
    "Run on northyour server goes on with this Mac closed4",
    "Run in cloudon claude.ai, from GitHub5",
  ]);
  await press(menu, "4");
  expect(button("Where it runs: Run on north").title).toBe(
    "north runs the session, so it goes on with this Mac closed.",
  );
  expect(document.querySelector(".kd-sky-path")?.textContent).toBe("acme/shop-web · runs on north");
  await waitFor(() =>
    expect(note()).toEqual([
      "north brings its clone of acme/shop-web up to date, and the session gets a branch and a folder of its own there.",
      "1 commit and 2 uncommitted files here aren’t in main on GitHub, so the session won’t have them.",
    ]),
  );
  // The model that is the default here may not be the one there.
  expect(button(/^Model:/).textContent).toContain("Default model");
  fireEvent.click(button(/^Model:/));
  fireEvent.keyDown(screen.getByRole("menu", { name: "Model" }), { key: "3" });
  await send();
  expect(there).toHaveBeenCalledExactlyOnceWith(
    { cwd: "/code/shop-web", folders: [], mode: null, model: "sonnet" },
    "Fix the cart total",
  );
  expect(onStart).not.toHaveBeenCalled();
});

it("goes to your server for a 4 pressed before the folder is read, once it is", async () => {
  let read = (_: SessionFolder): void => undefined;
  const { there, onStart } = await home(NORTH, new Promise<SessionFolder>((done) => (read = done)));
  write("Fix the cart total");
  await press(await where(), "4");
  expect(button("Where it runs: Run on north")).toBeTruthy();
  await send();
  expect(there).not.toHaveBeenCalled();
  await act(async () => read(FOLDER));
  await waitFor(() => expect(there).toHaveBeenCalledOnce());
  expect(onStart).not.toHaveBeenCalled();
});

it("says it in the singular of one file", async () => {
  await home(NORTH, {
    ...FOLDER,
    uncommitted: 1,
    cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 0 } },
  });
  await press(await where(), "4");
  await waitFor(() =>
    expect(note()[1]).toBe("1 uncommitted file here isn’t in main on GitHub, so the session won’t have it."),
  );
});

it("has no row for a server while you have none, and the cloud keeps its key", async () => {
  await home(null);
  expect(rows(await where())).toEqual(["Run in cloudon claude.ai, from GitHub4"]);
});

it("says in the row why the server can't have the folder", async () => {
  const since = new Date().setHours(10, 4, 0, 0);
  const whys: [Partial<ServerState>, string, Partial<SessionFolder>?][] = [
    [{ lost: { since, why: "No route" } }, "MoonVane hasn't reached it since 10:04. It tries again by itself."],
    [{ reached: false, repositories: null }, "MoonVane is reaching it."],
    [{ paused: true }, "It is paused, so nothing new starts there."],
    [{ repositories: null }, "Its MoonVane is older than this one. Run moonvane --remote-control update there first."],
    [{ repositories: [] }, "It doesn't have acme/shop-web. Clone it there first."],
    [{}, "A session there works in a git repository, and this folder isn't in one.", { repository: null }],
  ];
  for (const [state, why, folder] of whys) {
    await home({ ...NORTH, ...state }, { ...FOLDER, ...folder });
    const menu = await where();
    const row = within(menu).getByRole("menuitem", { name: /^Run on north/ });
    expect([row.getAttribute("aria-disabled"), row.textContent]).toEqual(["true", `Run on north${why}4`]);
    await press(menu, "4");
    expect(screen.queryByRole("button", { name: "Where it runs: Run on north" })).toBeNull();
    cleanup();
  }
});

it("runs nothing here when you disconnected the server since you picked it", async () => {
  const { onStart, there, is } = await home();
  write("Fix the cart total");
  await press(await where(), "4");
  is(null);
  expect(button("Where it runs: Run on your server")).toBeTruthy();
  await send();
  expect(await alert()).toContain("MoonVane has no server of yours now.");
  expect([onStart, there].map((start) => start.mock.calls.length)).toEqual([0, 0]);
  expect(box().value).toBe("Fix the cart total");
});

it("runs nothing here when the server went away since you picked it, and goes there once it is back", async () => {
  const { onStart, there, is } = await home();
  write("Fix the cart total");
  await press(await where(), "4");
  is({ ...NORTH, lost: { since: new Date().setHours(10, 4, 0, 0), why: "No route" } });
  const why = "MoonVane hasn't reached it since 10:04. It tries again by itself.";
  await waitFor(() => expect(note().join("||")).toBe(`Run on north isn’t for this folder now: ${why}`));
  await send();
  expect(await alert()).toContain(why);
  expect([onStart.mock.calls, there.mock.calls]).toEqual([[], []]);
  expect(box().value).toBe("Fix the cart total");
  is(NORTH);
  await send();
  expect(there).toHaveBeenCalledOnce();
});

it("keeps a ! line, an image and a set time from your server, and says why", async () => {
  const { there } = await home();
  await press(await where(), "4");
  write("! npm test");
  await send();
  expect(await alert()).toContain("A session on north takes a task, not a command. Pick This folder to run this here.");
  write("What is on this picture?");
  const png = new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });
  await act(async () => void fireEvent.paste(box(), { clipboardData: { files: [png], items: [], getData: () => "" } }));
  await screen.findByRole("img");
  await send();
  expect(await alert()).toContain("A session on north starts from text alone. Remove the images, or pick This folder.");
  expect(there).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: /^When it starts/ }));
  const clock = await screen.findByRole("dialog", { name: "When it starts" });
  expect(clock.textContent).toContain("A session on north starts now. Pick This folder to start at a set time.");
});

it("keeps empty Enter off when running on your server", async () => {
  const { onStart, there } = await home();
  await press(await where(), "4");
  const sendBtn = button(/^Send/) as HTMLButtonElement;
  expect(sendBtn.disabled).toBe(true);
  expect(box().placeholder).toBe("Message Claude");
  await send();
  expect(there).not.toHaveBeenCalled();
  expect(onStart).not.toHaveBeenCalled();
});
