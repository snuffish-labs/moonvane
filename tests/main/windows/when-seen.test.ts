import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { type SeenWindow, whenSeen } from "../../../src/main/windows/when-seen.js";

const windowOf = (is: { visible: boolean; minimized: boolean }) =>
  Object.assign(new EventEmitter(), { isVisible: () => is.visible, isMinimized: () => is.minimized });
async function settled(win: SeenWindow | null) {
  const seen = vi.fn();
  void whenSeen(win).then(seen);
  await Promise.resolve();
  await Promise.resolve();
  return seen;
}

it("settles at once for a window that can be seen, or where there is none", async () => {
  expect(await settled(windowOf({ visible: true, minimized: false }))).toHaveBeenCalled();
  expect(await settled(null)).toHaveBeenCalled();
});

it.each([
  ["hidden", { visible: false, minimized: false }, "show"],
  ["minimized", { visible: true, minimized: true }, "restore"],
])("waits for a %s window to come back, and leaves no listener on it", async (_, is, event) => {
  const win = windowOf(is);
  const seen = await settled(win);
  expect(seen).not.toHaveBeenCalled();
  win.emit(event);
  await Promise.resolve();
  await Promise.resolve();
  expect(seen).toHaveBeenCalledOnce();
  expect(win.eventNames()).toEqual([]);
});
