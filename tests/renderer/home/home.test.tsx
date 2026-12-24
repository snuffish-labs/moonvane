// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { OpenPlan } from "../../../src/main/plans/plans.js";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { SetupChecks } from "../../../src/renderer/home/SetupChecks.js";

afterEach(cleanup);

const NOW = 1_000_000_000;
const KLADLER = "/home/me/Projects/kladler";
const DOTFILES = "/home/me/dotfiles";
const recent = [
  { path: KLADLER, name: "kladler", lastUsed: NOW - 3_600_000, sessions: 1 },
  { path: DOTFILES, name: "dotfiles", lastUsed: NOW - 2 * 86_400_000, sessions: 1 },
];
const folderWith = (title: string): SessionFolder => ({
  ...{ branch: "main", uncommitted: 2, files: ["a.ts", "b.ts"], earlier: 1 },
  last: { sessionId: `past-${title}`, title, at: NOW, result: null, end: "done" },
});

function Held(props: Omit<HomeProps, "draft">) {
  return <Home {...props} draft={useHomeDraft()} />;
}

async function home(changes: Partial<HomeProps> = {}) {
  const props = {
    ...{ mac: false, lastFolder: null, recent, now: NOW, defaultModel: "Opus 5.5 · high", covered: false },
    pickFolder: vi.fn(async (): Promise<string | null> => "/home/me/elsewhere"),
    readFolder: vi.fn(async (cwd: string) => folderWith(`Last in ${cwd}`)),
    onStart: vi.fn(async () => undefined),
    openPlans: vi.fn(async (): Promise<OpenPlan[]> => []),
    onRunPlan: vi.fn(async () => undefined),
    onNewPlan: vi.fn(),
    onReview: vi.fn(async () => undefined),
    onContinue: vi.fn(async () => undefined),
    onResume: vi.fn(),
    ...changes,
  };
  const view = render(<Held {...props} />);
  await act(async () => undefined);
  return { ...props, rerender: (more: Partial<HomeProps>) => view.rerender(<Held {...props} {...more} />) };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const write = (value: string) => fireEvent.change(box(), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const title = () => screen.getByRole("heading", { level: 2 }).textContent;
const press = (key: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }));
/** The folder menu, opened with its key. */
async function folders() {
  await press("o", { ctrlKey: true });
  return screen.findByRole("menu", { name: "Folder" });
}
/** The menu of where the message goes. */
async function where() {
  fireEvent.click(button(/^Where it runs/));
  await screen.findByRole("menuitem", { name: /^Coordinate/ });
  return screen.getByRole("menu", { name: "Where it runs" });
}
const at = (cwd: string, mode: string | null = null, model: string | null = null) => ({ cwd, mode, model });

describe("home", () => {
  it("opens Settings › Accounts when clicking the not-signed-in setup check", () => {
    const onOpenSettings = vi.fn();
    render(
      <SetupChecks
        checks={[
          {
            ok: false,
            label: "Claude Code found, not signed in",
            detail: "Paste one in Settings › Accounts.",
            settingsFind: "Accounts",
          },
          { ok: true, label: "Session host ready", detail: null },
        ]}
        onOpenSettings={onOpenSettings}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Claude Code found, not signed in/ }));
    expect(onOpenSettings).toHaveBeenCalledWith("Accounts");
    expect(screen.queryByRole("button", { name: /Session host ready/ })).toBeNull();
  });

  it("opens in the folder of the session shown last, else the newest in the history", async () => {
    const readFolder = vi.fn(async () => folderWith("Old work"));
    const { rerender } = await home({ readFolder });
    expect(title()).toBe("What’s next in kladler?");
    await act(async () => rerender({ lastFolder: DOTFILES }));
    expect(title()).toBe("What’s next in dotfiles?");
    expect(readFolder.mock.calls).toEqual([[KLADLER], [DOTFILES]]);
  });

  it("starts with Enter, in the mode and on the model picked, and not before", async () => {
    const { onStart } = await home();
    expect(button(/^Send/).disabled).toBe(true);
    write("  Plan the release  ");
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "sonnet" } });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith(
        at(KLADLER, "plan", "sonnet"),
        { text: "Plan the release", images: [] },
        false,
      ),
    );
  });

  it("sends to the folder's coordinator once Coordinate is picked, and says when the repository has one", async () => {
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      ...(cwd === DOTFILES ? { coordinator: DOTFILES } : {}),
    });
    const { onStart } = await home({ readFolder });
    write("Do #4211 and #4215");
    const ways = within(await where()).getAllByRole("menuitem");
    expect(ways.map((w) => [w.textContent, w.getAttribute("aria-current")])).toEqual([
      ["This foldera session in ~/Projects/kladler1", "true"],
      ["Coordinatea coordinator splits up the work2", null],
      ["Run as phases…one session per phase of a planP", null],
    ]);
    fireEvent.click(ways[1] as HTMLElement);
    expect(button("Where it runs: Coordinate").title).toBe(
      "Your message goes to a coordinator for this folder, and it answers with a proposal.",
    );
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(button("Where it runs: Coordinate").title).toBe(
      "dotfiles already has a coordinator. Your message goes to it.",
    );
    fireEvent.keyDown(await where(), { key: "1" });
    expect(button("Where it runs: This folder")).toBeTruthy();
    fireEvent.keyDown(await where(), { key: "2" });
    fireEvent.keyDown(box(), { key: "Enter" });
    const first = { text: "Do #4211 and #4215", images: [] };
    await waitFor(() => expect(onStart).toHaveBeenCalledExactlyOnceWith(at(DOTFILES), first, true));
  });

  it("keeps a ! line while Coordinate is picked, and says how to run it", async () => {
    const { onStart } = await home();
    write("! npm test");
    fireEvent.keyDown(await where(), { key: "2" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toContain("Pick This folder to run this in a session.");
    expect(onStart).not.toHaveBeenCalled();
    expect((box() as HTMLTextAreaElement).value).toBe("! npm test");
  });

  it("sends a slash command and a ! line as written, but no ! without a command", async () => {
    const { onStart } = await home();
    write("!  ");
    await press("Enter");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onStart).not.toHaveBeenCalled();
    expect(button(/^Run(?! as)/).disabled).toBe(true);
    write("/code-review");
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onStart).toHaveBeenCalledWith(at(KLADLER), { text: "/code-review", images: [] }, false);
  });

  it("names the model a session starts on without a pick, and offers every mode after the user's own", async () => {
    await home();
    const options = (name: string) => [...screen.getByRole<HTMLSelectElement>("combobox", { name }).options];
    expect(options("Model")[0]?.textContent).toBe("Opus 5.5 · high");
    expect(options("Mode").map((o) => o.textContent)).toEqual([
      ...["Default mode", "Ask first", "Accept edits", "Plan", "Auto"],
    ]);
  });

  it("waits for a folder when there is none, keeping what is written", async () => {
    const { onStart, readFolder, pickFolder } = await home({ recent: [] });
    expect(title()).toBe("What should Claude work on?");
    expect(box().placeholder).toBe("Describe a task");
    expect(readFolder).not.toHaveBeenCalled();
    write("Fix the build");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect([button(/^Send/).disabled, button(/^Where it runs/).disabled]).toEqual([true, true]);
    // With no folder to list, the key goes straight to the system's picker.
    await press("o", { ctrlKey: true });
    expect(pickFolder).toHaveBeenCalledOnce();
    expect(title()).toBe("What’s next in elsewhere?");
    fireEvent.click(button(/^Send/));
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith(at("/home/me/elsewhere"), { text: "Fix the build", images: [] }, false),
    );
  });

  it("changes the folder from its menu by click or number, and goes back to the message", async () => {
    await home();
    const menu = await folders();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual([
      "kladler~/Projects/kladler1h1",
      "dotfiles~/dotfiles2d2",
      "Choose another folder…CtrlO",
      "Resume a CLI session…Ctrl⇧O",
    ]);
    // Ctrl2 is the window's key for a session, not a folder's.
    fireEvent.keyDown(menu, { key: "2", ctrlKey: true });
    expect(title()).toBe("What’s next in kladler?");
    await act(async () => void fireEvent.keyDown(menu, { key: "2" }));
    expect(title()).toBe("What’s next in dotfiles?");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    // Esc picks nothing, and goes back to where the menu was opened from.
    button(/^dotfiles/).focus();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "Escape" }));
    await waitFor(() => expect(document.activeElement).toBe(button(/^dotfiles/)));
    const again = await folders();
    await act(async () => void fireEvent.click(within(again).getByRole("menuitem", { name: /kladler/ })));
    expect(title()).toBe("What’s next in kladler?");
  });

  it("chooses any other folder with the menu's own key, and resumes a CLI session with or without it", async () => {
    const { pickFolder, onResume } = await home();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "o", ctrlKey: true }));
    expect(pickFolder).toHaveBeenCalledOnce();
    expect(title()).toBe("What’s next in elsewhere?");
    await act(async () => void fireEvent.keyDown(await folders(), { key: "O", ctrlKey: true, shiftKey: true }));
    await press("O", { ctrlKey: true, shiftKey: true });
    expect(onResume).toHaveBeenCalledTimes(2);
  });

  it("leaves its keys to a sheet that covers it", async () => {
    const { onResume } = await home({ covered: true });
    await press("o", { ctrlKey: true });
    await press("O", { ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onResume).not.toHaveBeenCalled();
  });

  it("never shows one folder's rows under another's name", async () => {
    let answer: (folder: SessionFolder) => void = () => undefined;
    const readFolder = vi.fn(async (cwd: string) =>
      cwd === KLADLER ? folderWith("Old work") : new Promise<SessionFolder>((done) => (answer = done)),
    );
    await home({ readFolder });
    expect(button("Continue Old work")).toBeTruthy();
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(screen.queryByRole("button", { name: /^Continue/ })).toBeNull();
    await act(async () => answer(folderWith("Shell aliases")));
    expect(button("Continue Shell aliases")).toBeTruthy();
  });

  it("continues the folder's last session, and reviews its uncommitted files in a session", async () => {
    const { onContinue, onReview } = await home();
    fireEvent.click(button(`Continue Last in ${KLADLER}`));
    expect(onContinue).toHaveBeenCalledWith(`past-Last in ${KLADLER}`);
    fireEvent.click(button("Review the files not committed"));
    await waitFor(() => expect(onReview).toHaveBeenCalledWith(at(KLADLER)));
  });

  it("shows why a session didn't start, and keeps the message to send again", async () => {
    const onStart = vi.fn(async () => Promise.reject(new Error("Claude Code isn't signed in")));
    await home({ onStart });
    write("Go");
    fireEvent.click(button(/^Send/));
    expect((await screen.findByRole("alert")).textContent).toBe("Claude Code isn't signed in");
    expect(box().value).toBe("Go");
    expect(button(/^Send/).disabled).toBe(false);
    // The box takes focus in an effect, which React can run just after the alert shows.
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("starts one session however often Send is pressed", async () => {
    const onStart = vi.fn(() => new Promise<void>(() => undefined));
    await home({ onStart });
    write("Go");
    fireEvent.click(button(/^Send/));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onStart).toHaveBeenCalledOnce();
    // Nor can more be written, since the start clears the box.
    expect(box().disabled).toBe(true);
    fireEvent.click(button(/^Help me debug/));
    expect(box().value).toBe("Go");
  });

  describe("Run as phases", () => {
    const plan = (name: string, number: number): OpenPlan => ({
      ...{ file: `${KLADLER}/docs/plans/${name}.md`, name, phases: 5 },
      next: { number, name: "Order emails" },
    });
    const openPlans = vi.fn(async () => [plan("Checkout rewrite", 3), plan("Move to Node 26", 1)]);
    const menu = async () => {
      fireEvent.keyDown(await where(), { key: "p" });
      await screen.findByRole("menuitem", { name: /^New plan/ });
      return screen.getByRole("menu", { name: "Run as phases" });
    };

    it("lists the folder's unfinished plans and runs the one picked, with the message", async () => {
      const { onRunPlan } = await home({ openPlans });
      write(" Keep the old API working. ");
      const items = within(await menu()).getAllByRole("menuitem");
      expect(items.map((i) => i.textContent)).toEqual([
        "Checkout rewritephase 3 of 5 · Order emails1",
        "Move to Node 26phase 1 of 5 · Order emails2",
        "New plan from what you wrote…N",
        "Choose a plan file…O",
      ]);
      expect(openPlans).toHaveBeenCalledWith(KLADLER);
      fireEvent.click(items[1] as HTMLElement);
      await waitFor(() =>
        expect(onRunPlan).toHaveBeenCalledWith(
          at(KLADLER),
          { text: "Keep the old API working.", images: [] },
          `${KLADLER}/docs/plans/Move to Node 26.md`,
        ),
      );
    });

    it("answers to a plan's number and to O for any other file, and says why a plan can't run", async () => {
      const onRunPlan = vi.fn(async () =>
        Promise.reject(new Error("Error invoking remote method 'plan:run': Error: The plan has no phases")),
      );
      await home({ openPlans, onRunPlan });
      fireEvent.keyDown(await menu(), { key: "1" });
      await waitFor(() => expect(onRunPlan.mock.lastCall?.at(2)).toBe(`${KLADLER}/docs/plans/Checkout rewrite.md`));
      expect((await screen.findByRole("alert")).textContent).toBe("The plan has no phases");
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.keyDown(await menu(), { key: "o" });
      await waitFor(() => expect(onRunPlan.mock.lastCall?.at(2)).toBeNull());
    });

    it("opens the New plan sheet with N for the folder, the picks and the message, and leaves home as it was", async () => {
      const { onNewPlan, onRunPlan } = await home({ openPlans });
      write(" Keep the old API working. ");
      fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "sonnet" } });
      fireEvent.keyDown(await menu(), { key: "n" });
      // The message is the plan's goal, so phase 1 doesn't get it a second time.
      const first = { text: "", images: [] };
      expect(onNewPlan).toHaveBeenCalledWith(at(KLADLER, null, "sonnet"), first, "Keep the old API working.");
      expect(onRunPlan).not.toHaveBeenCalled();
      expect(box().value).toBe(" Keep the old API working. ");
      fireEvent.click(within(await menu()).getByRole("menuitem", { name: /^New plan from what you wrote…/ }));
      expect(onNewPlan).toHaveBeenCalledTimes(2);
    });

    it("opens no menu for a folder left before its plans were read", async () => {
      let read = (_plans: OpenPlan[]) => {};
      await home({ openPlans: vi.fn(() => new Promise<OpenPlan[]>((resolve) => (read = resolve))) });
      fireEvent.click(within(await where()).getByRole("menuitem", { name: /^Run as phases/ }));
      await press("Escape");
      fireEvent.click(await within(await folders()).findByRole("menuitem", { name: /^dotfiles/ }));
      expect(title()).toBe("What’s next in dotfiles?");
      await act(async () => read([plan("Checkout rewrite", 3)]));
      expect(screen.queryByRole("menu", { name: "Run as phases" })).toBeNull();
    });

    it("says when the plans can't be read, and opens no menu", async () => {
      await home({ openPlans: vi.fn(async () => Promise.reject(new Error("EACCES"))) });
      fireEvent.keyDown(await where(), { key: "p" });
      expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the folder's plans: EACCES");
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });
});
