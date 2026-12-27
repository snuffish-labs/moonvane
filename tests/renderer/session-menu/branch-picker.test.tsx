// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { BranchPicker } from "../../../src/renderer/session-menu/BranchPicker.js";

afterEach(cleanup);

function show(read: () => Promise<string[]>) {
  const [onPick, onClose] = [vi.fn(), vi.fn()];
  render(<BranchPicker read={read} onPick={onPick} onClose={onClose} />);
  const field = screen.getByRole("combobox", { name: "Pick the branch this work lands on" });
  const rows = () => screen.queryAllByRole("option").map((o) => o.textContent);
  return { onPick, onClose, field, rows };
}

it("finds a branch as you type, and picks the highlighted one with ↵", async () => {
  const { onPick, onClose, field, rows } = show(async () => ["main", "release/2.4", "release/2.3"]);
  await waitFor(() => expect(rows()).toEqual(["main", "release/2.4", "release/2.3"]));
  fireEvent.change(field, { target: { value: "rel" } });
  expect(rows()).toEqual(["release/2.4", "release/2.3"]);
  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(onPick).toHaveBeenCalledExactlyOnceWith("release/2.3");
  expect(onClose).toHaveBeenCalledOnce();
});

it("says when nothing matches and when the branches can't be read, and picks nothing then", async () => {
  const { onPick, field, rows } = show(async () => ["main"]);
  await waitFor(() => expect(rows()).toEqual(["main"]));
  fireEvent.change(field, { target: { value: "zzz" } });
  expect(screen.getByRole("status").textContent).toBe("Nothing matches “zzz”.");
  fireEvent.keyDown(field, { key: "Enter" });
  expect(onPick).not.toHaveBeenCalled();
  cleanup();
  show(() => Promise.reject(new Error("no git")));
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the branches: no git");
});
