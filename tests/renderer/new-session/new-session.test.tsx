// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { RecentFolder } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewSessionSheet } from "../../../src/renderer/new-session/NewSessionSheet.js";

afterEach(cleanup);

const recent: RecentFolder[] = [
  { path: "/work/shop", name: "shop", lastUsed: 3, sessions: 2 },
  { path: "/work/api", name: "api", lastUsed: 2, sessions: 1 },
];

function sheet(over: Partial<Parameters<typeof NewSessionSheet>[0]> = {}) {
  const props = {
    open: true,
    recent,
    defaultModel: "Opus 5.5 · high" as string | null,
    pickFolder: vi.fn(async () => null as string | null),
    onStart: vi.fn(async () => undefined),
    onClose: vi.fn(),
    ...over,
  };
  render(<NewSessionSheet {...props} />);
  return props;
}

const start = () => screen.getByRole("button", { name: /^Start/ });
const radio = (name: RegExp) => screen.getByRole("radio", { name });

describe("NewSessionSheet", () => {
  it("starts in the newest project with the first message", async () => {
    const { onStart } = sheet();
    expect(radio(/shop/).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("radio", { name: /work/ }).map((r) => r.closest("label")?.textContent)).toEqual([
      "1shop/work/shop2 sessions",
      "2api/work/api1 session",
    ]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Fix the cart  " } });
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/shop", "Fix the cart", null, null));
  });

  it("picks a project with its number key, but not while typing the message", async () => {
    const { onStart } = sheet();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "2" });
    expect(radio(/shop/).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(start(), { key: "2" });
    expect(radio(/api/).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true });
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/api", "", null, null));
  });

  it("lists and picks a folder from the system picker, by its button or ⌘O", async () => {
    const pickFolder = vi.fn(async () => "/elsewhere/tool");
    const { onStart } = sheet({ pickFolder, mac: true });
    expect(screen.getByRole("button", { name: /^Choose another folder/ }).textContent).toBe("Choose another folder…⌘O");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "o", metaKey: true });
    await waitFor(() => expect(radio(/tool/).getAttribute("aria-checked")).toBe("true"));
    expect(pickFolder).toHaveBeenCalledOnce();
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/elsewhere/tool", "", null, null));
  });

  it("shows Ctrl instead of ⌘ off macOS", () => {
    sheet({ mac: false });
    expect(screen.getByRole("button", { name: /^Choose another folder/ }).textContent).toBe(
      "Choose another folder…CtrlO",
    );
    expect(start().textContent).toBe("StartCtrl↵");
    expect(document.body.textContent).not.toContain("⌘");
  });

  it("starts in the mode and on the model picked, each mode saying what it changes, and Cancel closes", async () => {
    const { onStart, onClose } = sheet();
    expect(screen.getAllByRole("radio", { name: /^(Default|Accept edits|Plan|Auto)$/ })).toHaveLength(4);
    expect(screen.getByText("Starts in your Claude Code settings' mode unless you pick one.")).toBeTruthy();
    expect(radio(/^Plan$/).closest("label")?.title).toBe("Claude plans and does not change files.");
    fireEvent.click(radio(/^Plan$/));
    fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "sonnet" } });
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/shop", "", "plan", "sonnet"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("names the model a session starts on without a pick, once main knows it", () => {
    sheet();
    const model = () => (screen.getByRole("combobox", { name: "Model" }) as HTMLSelectElement).selectedOptions[0];
    expect(model()?.textContent).toBe("Opus 5.5 · high");
    cleanup();
    sheet({ defaultModel: null });
    expect(model()?.textContent).toBe("Default model");
  });

  it("shows why a session didn't start, and can't start without a folder", async () => {
    sheet({ onStart: vi.fn(async () => Promise.reject(new Error("The project folder /work/shop does not exist."))) });
    fireEvent.click(start());
    expect((await screen.findByRole("alert")).textContent).toContain("does not exist");
    cleanup();
    sheet({ recent: [] });
    expect(screen.getByText(/No recent projects yet/)).toBeTruthy();
    expect((start() as HTMLButtonElement).disabled).toBe(true);
  });
});
