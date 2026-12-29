// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAskKeys } from "../../../src/renderer/chat/ask-keys.js";

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Question({ onEnter }: { onEnter: () => void }) {
  useAskKeys(true, { Enter: onEnter });
  return null;
}

it("gives a key to the newest of two questions, and to the other once that one is gone", () => {
  const [older, newer] = [vi.fn(), vi.fn()];
  const draw = (both: boolean) => (
    <>
      <Question onEnter={older} />
      {both && <Question onEnter={newer} />}
    </>
  );
  const { rerender } = render(draw(false));
  rerender(draw(true));
  vi.advanceTimersByTime(1000);
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(newer).toHaveBeenCalledOnce();
  expect(older).not.toHaveBeenCalled();
  rerender(draw(false));
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(older).toHaveBeenCalledOnce();
});
