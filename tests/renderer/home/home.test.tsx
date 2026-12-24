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
    onOpenCloud: vi.fn(async () => undefined),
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

  it("sends to the folder's coordinator while Coordinate is on, and says when the repository has one", async () => {
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      ...(cwd === DOTFILES ? { coordinator: DOTFILES } : {}),
    });
    const { onStart } = await home({ readFolder });
    const coordinate = button("Coordinate");
    expect([coordinate.getAttribute("aria-pressed"), coordinate.title]).toEqual([
      "false",
      "Your message goes to a coordinator for this folder, and it answers with a proposal.",
    ]);
    write("Do #4211 and #4215");
    fireEvent.click(coordinate);
    expect(coordinate.getAttribute("aria-pressed")).toBe("true");
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(button("Coordinate").title).toBe(
      "dotfiles already has a coordinator. With this on, your message goes to it.",
    );
    fireEvent.click(button("Coordinate"));
    expect(button("Coordinate").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("Coordinate"));
    fireEvent.keyDown(box(), { key: "Enter" });
    const first = { text: "Do #4211 and #4215", images: [] };
    await waitFor(() => expect(onStart).toHaveBeenCalledExactlyOnceWith(at(DOTFILES), first, true));
  });

  it("keeps a ! line while Coordinate is on, and says how to run it", async () => {
    const { onStart } = await home();
    write("! npm test");
    fireEvent.click(button("Coordinate"));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toContain("Turn Coordinate off to run this in a session.");
    expect(onStart).not.toHaveBeenCalled();
    expect((box() as HTMLTextAreaElement).value).toBe("! npm test");
  });

  it("opens claude.ai with the task while Run in cloud is on, and says where it runs and what it won't have", async () => {
    const readFolder = async () => ({
      ...folderWith("Old work"),
      cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
    });
    const { onStart, onOpenCloud } = await home({ readFolder });
    const path = () => document.querySelector(".kd-sky-path")?.textContent;
    const note = () => document.querySelector(".kd-composer-note")?.textContent;
    expect([path(), note()]).toEqual(["~/Projects/kladler on main", undefined]);
    write("Add a CSV export");
    button("Run in cloud").focus();
    fireEvent.click(button("Run in cloud"));
    expect(button("Run in cloud").getAttribute("aria-pressed")).toBe("true");
    // Enter goes to the message, not to the switch again.
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(path()).toBe("github.com/acme/shop-web at main · runs on claude.ai");
    expect(note()).toBe(
      "Opens claude.ai with this task filled in, and you press send there. It starts from main on GitHub." +
        "2 commits and 2 uncommitted files here aren’t in main on GitHub, so the cloud session won’t have them.",
    );
    // claude.ai has its own mode and model, and a coordinator and a plan's phases run here.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Coordinate|Run as phases/ })).toBeNull();
    fireEvent.click(button(/^Open on claude\.ai/));
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith(KLADLER, "Add a CSV export"));
    expect(onStart).not.toHaveBeenCalled();
  });

  it("says nothing is left behind when all of the folder is on GitHub, and that it can't tell without a default branch", async () => {
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      uncommitted: 0,
      cloud:
        cwd === DOTFILES
          ? { repository: "me/dotfiles", from: null }
          : { repository: "acme/shop-web", from: { branch: "trunk", ahead: 0 } },
    });
    await home({ readFolder });
    fireEvent.click(button("Run in cloud"));
    const note = () => [...document.querySelectorAll(".kd-composer-note p")].map((p) => p.textContent);
    expect(note()).toEqual([
      "Opens claude.ai with this task filled in, and you press send there. It starts from trunk on GitHub.",
    ]);
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    expect(document.querySelector(".kd-sky-path")?.textContent).toBe("github.com/me/dotfiles · runs on claude.ai");
    expect(note()).toEqual([
      "Opens claude.ai with this task filled in, and you press send there. It starts from the repository’s default branch on GitHub.",
      "This clone doesn’t know the default branch, so MoonVane can’t say which commits here it lacks.",
    ]);
  });

  it("keeps Run in cloud off where claude.ai can't clone the folder, and says why", async () => {
    const refused = "claude.ai clones only from GitHub, and its origin is dev.azure.com/contoso/shop/_git/shop-api.";
    const readFolder = async (cwd: string) => ({
      ...folderWith("Old work"),
      cloud: cwd === DOTFILES ? { refused } : { repository: "acme/shop-web", from: null },
    });
    const { onStart, onOpenCloud } = await home({ readFolder });
    write("Fix the login redirect loop.");
    fireEvent.click(button("Run in cloud"));
    await act(async () => void fireEvent.keyDown(await folders(), { key: "2" }));
    // The switch was on for the folder before: it doesn't carry over to one that can't go.
    expect([button("Run in cloud").disabled, button("Run in cloud").getAttribute("aria-pressed")]).toEqual([
      true,
      "false",
    ]);
    expect(document.querySelector(".kd-composer-note")?.textContent).toBe(
      `Run in cloud isn’t for this folder: ${refused} It runs on this computer.`,
    );
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(onOpenCloud).not.toHaveBeenCalled();
  });

  it("keeps a ! line and a pasted image out of the cloud, and says how to send them", async () => {
    const readFolder = async () => ({ ...folderWith("Old work"), cloud: { repository: "acme/shop-web", from: null } });
    const { onOpenCloud } = await home({ readFolder });
    fireEvent.click(button("Run in cloud"));
    write("! npm test");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toContain("Turn Run in cloud off to run this here.");
    write("What is on this picture?");
    const png = new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });
    await act(
      async () => void fireEvent.paste(box(), { clipboardData: { files: [png], items: [], getData: () => "" } }),
    );
    await screen.findByRole("img");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toContain("Remove the images, or turn Run in cloud off.");
    expect(onOpenCloud).not.toHaveBeenCalled();
  });

  it("shows why claude.ai didn't open, and keeps the task", async () => {
    const readFolder = async () => ({ ...folderWith("Old work"), cloud: { repository: "acme/shop-web", from: null } });
    const onOpenCloud = vi.fn(async () => Promise.reject(new Error("No browser to open it in")));
    await home({ readFolder, onOpenCloud });
    fireEvent.click(button("Run in cloud"));
    write("Add a CSV export");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain("No browser to open it in");
    expect(box().value).toBe("Add a CSV export");
  });

  it("sends a slash command and a ! line as written, but no ! without a command", async () => {
    const { onStart } = await home();
    write("!  ");
    await press("Enter");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onStart).not.toHaveBeenCalled();
    expect(button(/^Run(?! as| in)/).disabled).toBe(true);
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
    expect([button(/^Send/).disabled, button("Run as phases").disabled]).toEqual([true, true]);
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
      fireEvent.click(button("Run as phases"));
      return screen.findByRole("menu", { name: "Run as phases" });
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
      fireEvent.click(button("Run as phases"));
      fireEvent.click(await within(await folders()).findByRole("menuitem", { name: /^dotfiles/ }));
      expect(title()).toBe("What’s next in dotfiles?");
      await act(async () => read([plan("Checkout rewrite", 3)]));
      expect(screen.queryByRole("menu", { name: "Run as phases" })).toBeNull();
    });

    it("says when the plans can't be read, and opens no menu", async () => {
      await home({ openPlans: vi.fn(async () => Promise.reject(new Error("EACCES"))) });
      fireEvent.click(button("Run as phases"));
      expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the folder's plans: EACCES");
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });
});
