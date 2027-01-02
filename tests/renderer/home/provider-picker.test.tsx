// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import type { RecentFolder } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";

afterEach(cleanup);

const RECENT: RecentFolder[] = [{ path: "/work/shop-web", name: "shop-web", lastUsed: 20, sessions: 3 }];
const FOLDER: SessionFolder = { branch: "main", uncommitted: 0, files: [], earlier: 0, last: null };

function Harness(props: Partial<HomeProps>) {
  const draft = useHomeDraft();
  return (
    <Home
      mac={false}
      draft={draft}
      lastFolder={null}
      recent={RECENT}
      defaultModel="Opus 4.6"
      covered={false}
      pickFolder={vi.fn(async () => null)}
      readFolder={vi.fn(async () => FOLDER)}
      readFiles={vi.fn(async () => [])}
      onStart={vi.fn(async () => undefined)}
      onLibrary={vi.fn()}
      earlyStart={{ set: vi.fn(), onChange: () => () => undefined }}
      onSchedule={vi.fn(async () => null)}
      busy={[]}
      onRunPlan={vi.fn(async () => undefined)}
      onNewPlan={vi.fn()}
      onOpenCloud={vi.fn(async () => undefined)}
      openPlans={vi.fn(async () => [])}
      onReview={vi.fn(async () => undefined)}
      onContinue={vi.fn(async () => undefined)}
      onResume={vi.fn()}
      {...props}
    />
  );
}

describe("Home grouped provider/model picker (Direction E)", () => {
  it("groups Model menu into provider sections with DEFAULT marker and shows no pill on default provider", async () => {
    render(<Harness defaultProvider="claude" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Model:/ })).toBeTruthy());

    const modelBtn = screen.getByRole("button", { name: /^Model:/ });
    expect(modelBtn.querySelector(".kd-provider-badge")).toBeNull();
    expect(modelBtn.textContent).toBe("Opus 4.6▾");

    fireEvent.click(modelBtn);
    const menu = screen.getByRole("menu", { name: "Model" });
    const headings = [...menu.querySelectorAll(".kd-folder-heading")].map((el) => el.textContent);
    expect(headings).toEqual(["CLAUDE · DEFAULT", "ANTIGRAVITY"]);
  });

  it("shows a compact provider pill inside Model button, updates placeholder, hides Run in cloud, and passes provider on start", async () => {
    const onStart = vi.fn(async () => undefined);
    render(<Harness defaultProvider="claude" onStart={onStart} />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Model:/ })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /^Model:/ }));
    const menu = screen.getByRole("menu", { name: "Model" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Gemini 3 Pro/ }));

    const modelBtn = screen.getByRole("button", { name: "Model: Antigravity Gemini 3 Pro" });
    const pill = modelBtn.querySelector(".kd-provider-badge");
    expect(pill?.textContent).toBe("Antigravity");
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(
      "Message Antigravity, or press ↵ to open a session",
    );

    // Run in cloud (claude.ai) is hidden when Antigravity is picked.
    fireEvent.click(screen.getByRole("button", { name: /^Where it runs:/ }));
    const whereMenu = await screen.findByRole("menu", { name: "Where it runs" });
    await waitFor(() => expect(within(whereMenu).getByRole("menuitem", { name: /^This folder/ })).toBeTruthy());
    expect(within(whereMenu).queryByRole("menuitem", { name: /Run in cloud/ })).toBeNull();
    fireEvent.keyDown(whereMenu, { key: "Escape" });

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Fix checkout rounding" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    expect(onStart).toHaveBeenCalledWith(
      { cwd: "/work/shop-web", folders: [], mode: null, model: "gemini-3-pro", provider: "antigravity" },
      { text: "Fix checkout rounding", images: [] },
      "folder",
    );
  });

  it("puts Antigravity first with DEFAULT marker when defaultProvider is antigravity and pills Claude when picked", async () => {
    render(<Harness defaultProvider="antigravity" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Model:/ })).toBeTruthy());

    const modelBtn = screen.getByRole("button", { name: /^Model:/ });
    expect(modelBtn.querySelector(".kd-provider-badge")).toBeNull();
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(
      "Message Antigravity, or press ↵ to open a session",
    );

    fireEvent.click(modelBtn);
    const menu = screen.getByRole("menu", { name: "Model" });
    const headings = [...menu.querySelectorAll(".kd-folder-heading")].map((el) => el.textContent);
    expect(headings).toEqual(["ANTIGRAVITY · DEFAULT", "CLAUDE"]);

    fireEvent.click(within(menu).getByRole("menuitem", { name: /^Sonnet/ }));
    const updatedBtn = screen.getByRole("button", { name: "Model: Claude Sonnet" });
    expect(updatedBtn.querySelector(".kd-provider-badge")?.textContent).toBe("Claude");
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe(
      "Message Claude, or press ↵ to open a session",
    );
  });

  it("uses fetched providerModels when supplied", async () => {
    render(
      <Harness
        defaultProvider="claude"
        providerModels={{
          antigravity: [{ value: "gemini-neon", label: "Gemini Neon", note: "Default · Reasoning" }],
        }}
      />,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /^Model:/ })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /^Model:/ }));
    const menu = screen.getByRole("menu", { name: "Model" });
    expect(within(menu).getByRole("menuitem", { name: /Gemini Neon/ })).toBeTruthy();
  });

  it("forwards provider when scheduling a session from Home", async () => {
    const onSchedule = vi.fn<HomeProps["onSchedule"]>(async () => null);
    render(<Harness defaultProvider="antigravity" onSchedule={onSchedule} />);
    const whenBtn = await screen.findByRole("button", { name: /^When it starts/ });

    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "Check open issues" } });
    fireEvent.click(whenBtn);
    const dialog = await screen.findByRole("dialog", { name: "When it starts" });
    fireEvent.keyDown(within(dialog).getByRole("button", { name: /^Now/ }), { key: "4" });
    const time = within(dialog).getByLabelText("Time");
    fireEvent.change(time, { target: { value: "09:30" } });
    fireEvent.keyDown(time, { key: "Enter" });
    fireEvent.keyDown(box, { key: "Enter" });

    await waitFor(() => expect(onSchedule).toHaveBeenCalledOnce());
    expect(onSchedule.mock.calls[0]?.[0]).toMatchObject({
      provider: "antigravity",
      message: "Check open issues",
    });
  });
});
