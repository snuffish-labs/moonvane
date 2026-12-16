// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Home } from "../src/renderer/home/Home.js";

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
) {
  render(<Home mac={false} recent={recent} now={NOW} covered={covered} pickFolder={pickFolder} onStart={onStart} />);
  return { onStart, pickFolder };
}

const startButton = () => screen.getByRole("button", { name: /^Start/ }) as HTMLButtonElement;
const box = () => screen.getByRole("textbox", { name: "What should Claude work on?" });

describe("the home composer", () => {
  it("lists the history's folders with their path and age", () => {
    home();
    expect(screen.getByRole("button", { name: /kladler/ }).textContent).toBe("kladler~/Projects/kladler1h");
    expect(screen.getByRole("button", { name: /dotfiles/ }).textContent).toBe("dotfiles~/dotfiles2d");
  });

  it("starts only with a folder and a message, and sends both with Ctrl+Enter", async () => {
    const { onStart } = home();
    fireEvent.change(box(), { target: { value: "  Fix the build  " } });
    expect(startButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /dotfiles/ }));
    expect(startButton().disabled).toBe(false);
    fireEvent.keyDown(box(), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onStart).toHaveBeenCalledWith("/home/me/dotfiles", "Fix the build"));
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
});
