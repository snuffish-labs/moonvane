// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import { CloudReview } from "../../../src/renderer/cloud/CloudReview.js";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const file = (path: string, blob: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob },
  hunks: [
    {
      ...{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "" },
      lines: [{ kind: "add", text: `const at = "${path}";`, new: 1 }],
    },
  ],
});

const session: CloudRow = {
  ...{ id: "cloud-csv", name: "CSV export for reports", task: "Add a CSV export.", openedAt: 1 },
  ...{ repository: "acme/shop-web", folder: "/work/shop-web", branch: "claude/csv-export", from: "main" },
  pushed: { sha: "9a40c57", subject: "Test the CSV export", at: 2, ahead: null },
  ...{ pull: null, home: null, readAt: 3, failed: null, unread: null },
};

const never = () => Promise.reject(new Error("Not part of this test"));
const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
const list = () => screen.findByRole("navigation", { name: "Changed files" });
const viewedBox = async (path: string) =>
  within(await list()).findByRole<HTMLInputElement>("checkbox", { name: `Viewed ${path}` });

function review(props: Partial<Parameters<typeof CloudReview>[0]> = {}) {
  const diff = vi.fn(async () => [file("src/a.ts", "b1"), file("src/b.ts", "b2")]);
  const onBack = vi.fn();
  const shown = render(<CloudReview session={session} diff={diff} lines={never} onBack={onBack} mac {...props} />);
  return { diff, onBack, ...shown };
}

describe("Review of a cloud session (plan CL8)", () => {
  it("shows what the branch changed against the branch it started from, and goes back", async () => {
    const { diff, onBack } = review();
    expect(screen.getByText("claude/csv-export against main")).toBeTruthy();
    expect(
      screen.getByText(/You write to the session on claude\.ai, so this review takes no comments\.$/),
    ).toBeTruthy();
    expect(await screen.findByText("0 of 2 viewed")).toBeTruthy();
    expect(diff).toHaveBeenCalledExactlyOnceWith("cloud-csv");
    fireEvent.click(screen.getByRole("button", { name: /^Back to the session/ }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("only reads: a line takes no comment, and a file isn't opened in an editor", async () => {
    review();
    const row = (await viewedBox("src/b.ts")).closest(".kd-file-menu") as HTMLElement;
    rightClick(row);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Copy path", "Mark viewedV"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const code = [...document.querySelectorAll("code.kd-diff-code")].find((c) => c.textContent?.includes("src/a.ts"));
    rightClick(code?.closest(".kd-review-row") as Element);
    expect(screen.queryByRole("menuitem", { name: /^Comment/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /^Ask Claude/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Comment on/ })).toBeNull();
  });

  it("keeps which files you viewed under the session, across a launch", async () => {
    const first = review();
    fireEvent.click(await viewedBox("src/a.ts"));
    expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
    first.unmount();
    review();
    expect(await screen.findByText("1 of 2 viewed")).toBeTruthy();
    expect((await viewedBox("src/a.ts")).checked).toBe(true);
    // Another session's review starts with none.
    cleanup();
    review({ session: { ...session, id: "cloud-texts" } });
    expect(await screen.findByText("0 of 2 viewed")).toBeTruthy();
  });

  it("reads the branch again when it has a new commit, and says why when it can't be read", async () => {
    const { diff, rerender, onBack } = review();
    await screen.findByText("0 of 2 viewed");
    const failing = vi.fn(async () => {
      throw new Error("git diff failed in /work/shop-web: bad object b71e04d");
    });
    const pushed = { sha: "b71e04d", subject: "Export the report list as CSV", at: 3, ahead: null };
    rerender(<CloudReview session={{ ...session, pushed }} diff={failing} lines={never} onBack={onBack} mac />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "git diff failed in /work/shop-web: bad object b71e04d",
    );
    expect(diff).toHaveBeenCalledOnce();
    expect(failing).toHaveBeenCalledOnce();
  });

  it("keeps what shows while a new commit's changes are read", async () => {
    const { rerender, onBack } = review();
    await screen.findByText("0 of 2 viewed");
    let answer: (files: FileDiff[]) => void = () => undefined;
    const slow = () => new Promise<FileDiff[]>((resolve) => (answer = resolve));
    const pushed = { sha: "b71e04d", subject: "Export the report list as CSV", at: 3, ahead: null };
    rerender(<CloudReview session={{ ...session, pushed }} diff={slow} lines={never} onBack={onBack} mac />);
    expect(screen.queryByText("Reading the changes…")).toBeNull();
    expect(screen.getByText("0 of 2 viewed")).toBeTruthy();
    answer([file("src/a.ts", "b1")]);
    expect(await screen.findByText("0 of 1 viewed")).toBeTruthy();
  });

  it("says so when the branch has the same files as where it started", async () => {
    review({ diff: async () => [] });
    expect(await screen.findByText("claude/csv-export has the same files as main.")).toBeTruthy();
  });

  it("focuses the diffs once the changes load so V marks a file without clicking first", async () => {
    review();
    expect(await screen.findByText("0 of 2 viewed")).toBeTruthy();
    const diffs = document.querySelector<HTMLElement>(".kd-review-diffs");
    await waitFor(() => expect(document.activeElement).toBe(diffs));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "v", code: "KeyV" });
    expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
  });
});
