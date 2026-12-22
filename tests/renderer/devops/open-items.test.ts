// @vitest-environment jsdom
import type { Work } from "@moonvane/azure-devops/protocol";
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useOpenItems } from "../../../src/renderer/devops/open-items.js";

const synced: Work = {
  state: "synced",
  at: "",
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};
const item = { organization: "shop", id: 9012, title: "Retry" };

it.each([{ state: "signed-out" }, { state: "syncing" }] satisfies Work[])(
  "closes the open item for good when the work is $state",
  (gone) => {
    const { result, rerender } = renderHook(({ work }: { work: Work }) => useOpenItems(work), {
      initialProps: { work: synced as Work },
    });
    act(() => result.current[1]([item]));
    expect(result.current[0]).toEqual([item]);
    rerender({ work: gone });
    expect(result.current[0]).toEqual([]);
    rerender({ work: synced });
    expect(result.current[0]).toEqual([]);
  },
);
