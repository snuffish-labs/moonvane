// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Home } from "../../../src/renderer/home/Home.js";
import { SetupChecks } from "../../../src/renderer/home/SetupChecks.js";

afterEach(cleanup);

const NOW = 1_000_000_000;
const recent = [
  { path: "/home/me/Projects/kladler", name: "kladler", lastUsed: NOW - 3_600_000, sessions: 1 },
  { path: "/home/me/dotfiles", name: "dotfiles", lastUsed: NOW - 2 * 86_400_000, sessions: 1 },
];

function home(
  onStart = vi.fn(async () => undefined),
  pickFolder = vi.fn(async () => "/home/me/elsewhere"),
  covered = false,
  onRunPlan = vi.fn(async (_cwd: string, _message: string) => undefined),
) {
  const onResume = vi.fn();
  const pathOf = vi.fn((file: File) => (file.name === "shop-web" ? "/home/me/work/shop-web" : ""));
  render(
    <Home
      mac={false}
      recent={recent}
      now={NOW}
      defaultModel="Opus 5.5 · high"
      covered={covered}
      pickFolder={pickFolder}
      onStart={onStart}
      onRunPlan={onRunPlan}
      onResume={onResume}
      pathOf={pathOf}
    />,
  );
  return { onStart, onRunPlan, pickFolder, onResume };
}

const startButton = () => screen.getByRole("button", { name: /^Start/ }) as HTMLButtonElement;
const box = () => screen.getByRole("textbox", { name: "What should Claude work on?" });

describe("the home composer", () => {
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

  it("lists the history's folders with their path and age", () => {
    home();
    expect(screen.getByRole("button", { name: /kladler/ }).textContent).toBe("kladler~/Projects/kladler1hStart here");
    expect(screen.getByRole("button", { name: /dotfiles/ }).textContent).toBe("dotfiles~/dotfiles2dStart here");
  });

  it("starts only with a folder and a message, and sends both with Ctrl+Enter", async () => {
    const { onStart } = home();
    fireEvent.change(box(), { target: { value: "  Fix the build  " } });
    expect(startButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /dotfiles/ }));
    expect(startButton().disabled).toBe(false);
    fireEvent.keyDown(box(), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/home/me/dotfiles", "Fix the build", null, null));
  });

  it("starts in the mode and on the model picked under the box", async () => {
    const { onStart } = home();
    fireEvent.click(screen.getByRole("button", { name: /kladler/ }));
    fireEvent.change(box(), { target: { value: "Plan the release" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "sonnet" } });
    fireEvent.click(startButton());
    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith("/home/me/Projects/kladler", "Plan the release", "plan", "sonnet"),
    );
  });

  it("names the model a session starts on without a pick", () => {
    home();
    const model = screen.getByRole("combobox", { name: "Model" }) as HTMLSelectElement;
    expect(model.selectedOptions[0]?.textContent).toBe("Opus 5.5 · high");
  });

  it("offers the user's own mode first, and leaves Claude Code's ask-for-everything mode to the sheet", () => {
    home();
    const modes = [...screen.getByRole("combobox", { name: "Mode" }).querySelectorAll("option")].map(
      (o) => o.textContent,
    );
    expect(modes).toEqual(["Default mode", "Accept edits", "Plan", "Auto"]);
  });

  it("resumes a CLI session from History with the button or Ctrl+Shift+O, but not under the sheet", () => {
    const { onResume, pickFolder } = home();
    fireEvent.click(screen.getByRole("button", { name: /Resume a CLI session/ }));
    fireEvent.keyDown(window, { key: "O", ctrlKey: true, shiftKey: true });
    expect(onResume).toHaveBeenCalledTimes(2);
    expect(pickFolder).not.toHaveBeenCalled();
    cleanup();
    const covered = home(undefined, undefined, true);
    fireEvent.keyDown(window, { key: "O", ctrlKey: true, shiftKey: true });
    expect(covered.onResume).not.toHaveBeenCalled();
  });

  it("takes a folder dropped anywhere on home as the folder, keeping the message, mode and model", async () => {
    const { onStart } = home();
    fireEvent.change(box(), { target: { value: "Fix checkout" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    fireEvent.drop(screen.getByRole("region", { name: "Home" }), {
      dataTransfer: { files: [new File([], "shop-web")] },
    });
    fireEvent.click(startButton());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/home/me/work/shop-web", "Fix checkout", "plan", null));
  });

  it("says when a dropped item isn't on this computer, and leaves dropped text to the box", async () => {
    home();
    const region = screen.getByRole("region", { name: "Home" });
    expect(fireEvent.drop(region, { dataTransfer: { files: [] } })).toBe(true);
    fireEvent.drop(region, { dataTransfer: { files: [new File([], "elsewhere")] } });
    expect((await screen.findByRole("alert")).textContent).toBe("That isn't a folder on this computer.");
  });

  it("stops folder drop propagation so a window-wide drop handler does not also start a session", () => {
    const outerDrop = vi.fn();
    const { container } = render(
      <section aria-label="Window" onDrop={outerDrop}>
        <Home
          mac={false}
          recent={recent}
          now={NOW}
          defaultModel="Opus 5.5 · high"
          covered={false}
          pickFolder={vi.fn(async () => null)}
          onStart={vi.fn(async () => undefined)}
          onRunPlan={vi.fn(async () => undefined)}
          onResume={vi.fn()}
          pathOf={() => "/home/me/work/shop-web"}
        />
      </section>,
    );
    const region = container.querySelector(".kd-home") as HTMLElement;
    fireEvent.drop(region, { dataTransfer: { files: [new File([], "shop-web")] } });
    expect(outerDrop).not.toHaveBeenCalled();
  });

  it("chooses any folder with Ctrl+O or the folder chip", async () => {
    const { pickFolder } = home();
    fireEvent.keyDown(window, { key: "o", ctrlKey: true });
    await waitFor(() => expect(screen.getByRole("button", { name: /elsewhere/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /elsewhere/ }));
    expect(pickFolder).toHaveBeenCalledTimes(2);
  });

  it("leaves Ctrl+O to the New session sheet while it covers home", () => {
    const { pickFolder } = home(undefined, undefined, true);
    fireEvent.keyDown(window, { key: "o", ctrlKey: true });
    expect(pickFolder).not.toHaveBeenCalled();
  });

  it("shows why a session didn't start", async () => {
    home(vi.fn(async () => Promise.reject(new Error("vc exited (1) before it was ready"))));
    fireEvent.click(screen.getByRole("button", { name: /kladler/ }));
    fireEvent.change(box(), { target: { value: "Go" } });
    fireEvent.click(startButton());
    expect((await screen.findByRole("alert")).textContent).toBe("vc exited (1) before it was ready");
  });

  it("runs the folder's plan as phases, with the message after the phase's", async () => {
    const { onRunPlan, onStart } = home();
    const run = screen.getByRole("button", { name: "Run as phases" }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /kladler/ }));
    expect(run.disabled).toBe(false);
    fireEvent.change(box(), { target: { value: " Keep the old API working. " } });
    fireEvent.click(run);
    await waitFor(() =>
      expect(onRunPlan).toHaveBeenCalledWith("/home/me/Projects/kladler", "Keep the old API working.", null, null),
    );
    expect(onStart).not.toHaveBeenCalled();
  });

  it("shows why a plan can't run under the box", async () => {
    const refused = vi.fn(async () => {
      throw new Error("Every phase of docs/plan.md is done");
    });
    home(undefined, undefined, false, refused);
    fireEvent.click(screen.getByRole("button", { name: /kladler/ }));
    fireEvent.click(screen.getByRole("button", { name: "Run as phases" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Every phase of docs/plan.md is done");
  });
});

describe("a folder row's menu", () => {
  it("has no top, and Start here picks the folder for the composer as the row does", async () => {
    home();
    const row = screen.getByRole("button", { name: /dotfiles/ });
    fireEvent.contextMenu(row, { button: 2, clientX: 5, clientY: 5 });
    const menu = screen.getByRole("menu", { name: "/home/me/dotfiles" });
    expect(menu.querySelector(".kd-ctx-head, .kd-ctx-title")).toBeNull();
    // A right-click chooses nothing.
    expect(row.getAttribute("aria-pressed")).toBe("false");
    expect(row.parentElement?.hasAttribute("data-open")).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Start here" }));
    await waitFor(() => expect(row.getAttribute("aria-pressed")).toBe("true"));
    expect(document.querySelectorAll('.kd-home-folder[aria-pressed="true"]')).toHaveLength(1);
  });
});
