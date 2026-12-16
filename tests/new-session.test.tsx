// @vitest-environment jsdom
import "./setup-ui-sdk.js";
import type { RecentFolder } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewSessionSheet } from "../src/renderer/new-session/NewSessionSheet.js";

afterEach(cleanup);

const recent: RecentFolder[] = [
  { path: "/work/shop", name: "shop", lastUsed: 3 },
  { path: "/work/api", name: "api", lastUsed: 2 },
];

function sheet(over: Partial<Parameters<typeof NewSessionSheet>[0]> = {}) {
  const props = {
    open: true,
    recent,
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
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Fix the cart  " } });
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/shop", "Fix the cart", null));
  });

  it("picks a project with its number key, but not while typing the message", async () => {
    const { onStart } = sheet();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "2" });
    expect(radio(/shop/).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(start(), { key: "2" });
    expect(radio(/api/).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true });
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/api", "", null));
  });

  it("lists and picks a folder from the system picker", async () => {
    const { onStart } = sheet({ pickFolder: vi.fn(async () => "/elsewhere/tool") });
    fireEvent.click(screen.getByRole("button", { name: "Other folder…" }));
    await waitFor(() => expect(radio(/tool/).getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/elsewhere/tool", "", null));
  });

  it("starts in the mode picked, and says what it changes", async () => {
    const { onStart } = sheet();
    expect(screen.getByText("The mode from your Claude Code settings.")).toBeTruthy();
    fireEvent.click(radio(/^Plan only$/));
    expect(screen.getByText("Claude plans and does not change files.")).toBeTruthy();
    fireEvent.click(start());
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/work/shop", "", "plan"));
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
