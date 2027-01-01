// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ServerState } from "../../../src/main/server/server-sessions.js";
import { YourServer } from "../../../src/renderer/settings/YourServer.js";

afterEach(cleanup);

const north: ServerState = {
  address: "sam@north",
  name: "north",
  reached: true,
  paused: false,
  lost: null,
  repositories: [],
};

function open(first: ServerState | null, onAddress = vi.fn(async (_: string | null) => undefined)) {
  let tell = (_: ServerState | null): void => undefined;
  const tryNow = vi.fn(async () => undefined);
  const onChange = (fn: typeof tell) => {
    tell = fn;
    fn(first);
    return () => undefined;
  };
  render(<YourServer bridge={{ onChange, tryNow, start: async () => "" }} onAddress={onAddress} />);
  return { onAddress, tryNow, is: (next: ServerState | null) => act(() => tell(next)) };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Where it is" });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const words = () => document.querySelector(".kd-settings-group")?.textContent;

it("goes to the address you write, and says that it is reached once it is", async () => {
  const { onAddress, is } = open(null);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(true);
  fireEvent.change(box(), { target: { value: " sam@north " } });
  await press("Connect");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith("sam@north");
  is({ ...north, reached: false });
  expect(words()).toContain("Reaching it…");
  is(north);
  expect(words()).toContain("Connectionnorthsam@north · reached now");
  is({ ...north, paused: true });
  expect(words()).toContain("sam@north · reached now · paused");
});

it("says why it can't be reached, tries again, and keeps the address to put it right", async () => {
  const why = "sam@nort: Could not resolve hostname nort";
  const { onAddress, tryNow, is } = open({
    ...{ address: "sam@nort", name: "nort", reached: false, paused: false, repositories: null },
    lost: { since: 5, why },
  });
  expect(words()).toContain(`MoonVane can't reach it${why}`);
  await press("Try again");
  expect(tryNow).toHaveBeenCalledOnce();
  await press("Change");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith(null);
  is(null);
  expect(box().value).toBe("sam@nort");
});

it("says since when one that was reached can't be, and lets go of it", async () => {
  const since = new Date().setHours(0, 0, 0, 0);
  const { onAddress } = open({ ...north, lost: { since, why: "The line was cut." } });
  expect(words()).toMatch(/sam@north · not reached since (00:00|12:00 AM)\. The line was cut\./);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  await press("Disconnect");
  expect(onAddress).toHaveBeenCalledExactlyOnceWith(null);
});

it("says in the address's row why main took no such address", async () => {
  open(
    null,
    vi.fn(async () => {
      throw new Error("A server's address is one word");
    }),
  );
  fireEvent.change(box(), { target: { value: "sam north" } });
  await press("Connect");
  const row = box().closest<HTMLElement>(".kd-settings-row");
  expect(row && within(row).getByRole("alert").textContent).toBe("A server's address is one word");
  expect(box().value).toBe("sam north");
});
