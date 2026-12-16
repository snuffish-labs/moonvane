// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileDiff } from "../src/diff.js";
import { ReviewView } from "../src/renderer/review/ReviewView.js";

afterEach(cleanup);

const changed: FileDiff = {
  path: "src/a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  hunks: [
    {
      oldStart: 4,
      oldLines: 2,
      newStart: 4,
      newLines: 2,
      section: "function a()",
      lines: [
        { kind: "context", text: "keep", old: 4, new: 4 },
        { kind: "del", text: "old line", old: 5 },
        { kind: "add", text: "new line", new: 5 },
      ],
    },
  ],
};
const renamed: FileDiff = {
  path: "b.ts",
  oldPath: "old-b.ts",
  status: "renamed",
  binary: false,
  added: 0,
  removed: 0,
  hunks: [],
};

describe("ReviewView", () => {
  it("lists the changed files and shows each one's lines, saying what was added and removed", async () => {
    render(<ReviewView sessionId="1" diff={() => Promise.resolve([changed, renamed])} />);
    const files = await screen.findByRole("navigation", { name: "Changed files" });
    expect(files.textContent).toContain("src/a.ts");
    expect(files.textContent).toContain("old-b.ts → b.ts");
    const file = screen.getByRole("article", { name: "src/a.ts" });
    expect(file.textContent).toContain("@@ −4,2 +4,2 @@ function a()");
    expect(file.textContent).toContain("removed: old line");
    expect(file.textContent).toContain("added: new line");
    expect(screen.getByText("0 of 2 viewed")).toBeTruthy();
  });

  it("folds a file once it is marked viewed, and counts it", async () => {
    render(<ReviewView sessionId="1" diff={() => Promise.resolve([changed, renamed])} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Viewed src/a.ts" }));
    expect(screen.getByRole("article", { name: "src/a.ts" }).textContent).not.toContain("new line");
    expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
  });

  it("forgets what was viewed when it shows another session", async () => {
    const diff = () => Promise.resolve([changed]);
    const { rerender } = render(<ReviewView sessionId="1" diff={diff} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Viewed src/a.ts" }));
    rerender(<ReviewView sessionId="2" diff={diff} />);
    expect(((await screen.findByRole("checkbox", { name: "Viewed src/a.ts" })) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  it("asks for the scope picked, starting with the whole session", async () => {
    const diff = vi.fn((_id: string, _scope: string) => Promise.resolve([changed]));
    render(<ReviewView sessionId="1" diff={diff} />);
    await screen.findByText("src/a.ts", { selector: "h3" });
    expect(diff).toHaveBeenLastCalledWith("1", "session");
    fireEvent.click(screen.getByRole("button", { name: "Branch vs main" }));
    expect(diff).toHaveBeenLastCalledWith("1", "branch");
    expect(screen.getByRole("button", { name: "Branch vs main" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows git's error, and says so when nothing changed", async () => {
    const { unmount } = render(
      <ReviewView sessionId="1" diff={() => Promise.reject(new Error("fatal: not a git repository"))} />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe("fatal: not a git repository");
    unmount();
    render(<ReviewView sessionId="1" diff={() => Promise.resolve([])} />);
    expect(await screen.findByText("No changes in this scope.")).toBeTruthy();
  });
});
