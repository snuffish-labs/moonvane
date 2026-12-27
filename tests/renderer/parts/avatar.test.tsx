// @vitest-environment jsdom
import type { Inbox } from "@moonvane/azure-devops/protocol";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Avatar, ReadAvatar } from "../../../src/renderer/parts/Avatar.js";

afterEach(cleanup);

const SRC = "data:image/png;base64,AA==";
const synced = (at: string): Inbox => ({ state: "synced", at, pulls: [], failures: [], error: null });
const anna = (read: (avatar: string) => Promise<string>, avatar?: string, inbox = synced("1")) => (
  <ReadAvatar value={{ read, inbox }}>
    <Avatar name="Anna Lind" avatar={avatar} />
  </ReadAvatar>
);
const show = (...args: Parameters<typeof anna>) => render(anna(...args)).container;

it("shows a person's initials until their picture comes, then the picture at once wherever they show again", async () => {
  const read = vi.fn(async () => SRC);
  const first = show(read, "contoso/aad.anna");
  expect(first.textContent).toBe("AL");
  await waitFor(() => expect(first.querySelector("img")?.getAttribute("src")).toBe(SRC));
  expect(first.textContent).toBe("");
  expect(read).toHaveBeenCalledWith("contoso/aad.anna");
  expect(show(read, "contoso/aad.anna").querySelector("img")).not.toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
});

it("keeps the initials when there is no picture or it can't be read", async () => {
  const read = vi.fn(() => Promise.reject(new Error("answered 404")));
  expect(show(read).textContent).toBe("AL");
  expect(read).not.toHaveBeenCalled();
  const failed = show(read, "contoso/aad.gone");
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  expect(failed.textContent).toBe("AL");
});

it("asks again for a picture that failed once the inbox syncs, while it still shows", async () => {
  const read = vi.fn(async () => SRC).mockRejectedValueOnce(new Error("offline"));
  const { container, rerender } = render(anna(read, "contoso/aad.later"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  rerender(anna(read, "contoso/aad.later", synced("2")));
  await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
});
