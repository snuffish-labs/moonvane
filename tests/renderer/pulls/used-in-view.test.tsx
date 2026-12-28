// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UsedIn } from "../../../src/renderer/pulls/UsedIn.js";
import type { UsedName } from "../../../src/renderer/pulls/used-in.js";

afterEach(cleanup);

const use = (path: string, line: number, text = "Loan next;") => ({ path, line, text });

function show(...names: UsedName[]) {
  const onGo = vi.fn();
  render(<UsedIn where="this PR" names={names} onGo={onGo} />);
  return { onGo, used: screen.getByRole("region", { name: "Used in this PR" }) };
}
const button = (name: string) => screen.getByRole("button", { name });

describe("Used in this PR", () => {
  it("names the files that use each name, the most uses first, and how many test files do", () => {
    const { onGo, used } = show(
      {
        name: "Loan",
        uses: [use("src/Job.cs", 7), use("src/Finder.cs", 5), use("src/Finder.cs", 9), use("tests/FinderTests.cs", 3)],
      },
      { name: "Rules", uses: [use("src/Job.cs", 3)] },
      { name: "Fee", uses: [] },
    );
    expect([...used.querySelectorAll(".kd-used > li")].map((li) => li.textContent)).toEqual([
      "Loan4 linesFinder, Job · 1 test file",
      "Rules1 lineJob · no test",
      "FeeIn no other changed file",
    ]);
    fireEvent.click(button("Finder"));
    expect(onGo).toHaveBeenCalledWith("src/Finder.cs", 5);
  });

  it("opens a name on its lines by file, tests last, each a way there, and folds it again", () => {
    const { onGo } = show({
      name: "Loan",
      uses: [
        use("tests/FinderTests.cs", 3),
        use("tests/FinderTests.cs", 4),
        use("src/Finder.cs", 9, "    public async IAsyncEnumerable<Loan> Find()"),
      ],
    });
    fireEvent.click(button("Loan"));
    expect(button("Loan").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("list", { name: /^Loan in/ }).map((l) => l.getAttribute("aria-label"))).toEqual([
      "Loan in src/Finder.cs",
      "Loan in tests/FinderTests.cs",
    ]);
    // The line is cut so that the name is in sight; the whole of it is on hover.
    const line = screen.getByTitle("public async IAsyncEnumerable<Loan> Find()");
    expect(line.textContent).toBe("9…ble<Loan> Find()");
    fireEvent.click(line);
    expect(onGo).toHaveBeenCalledWith("src/Finder.cs", 9);
    fireEvent.click(button("Loan"));
    expect(screen.queryByRole("list", { name: /^Loan in/ })).toBeNull();
  });

  it("counts the files past the third, and a count opens the name and leaves the focus on it", () => {
    show({ name: "Loan", uses: ["A", "B", "C", "D", "E"].map((f, i) => use(`src/${f}.cs`, i + 1)) });
    fireEvent.click(button("2 more"));
    expect(screen.getAllByRole("list", { name: /^Loan in/ })).toHaveLength(5);
    expect(document.activeElement).toBe(button("Loan"));
  });

  it("says the folder of files that share a name", () => {
    const { used } = show({ name: "Loan", uses: [use("src/a/index.ts", 1), use("src/b/index.ts", 2), use("c.ts", 3)] });
    expect(
      within(used)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Loan", "a/index", "b/index", "c"]);
  });

  it("lists at most three names that nothing uses", () => {
    const unused = ["One", "Two", "Three", "Four", "Five"].map((name) => ({ name, uses: [] }));
    const { used } = show({ name: "Loan", uses: [use("tests/LoanTests.cs", 3)] }, ...unused);
    expect(used.textContent).toContain("Loan1 line 1 test file");
    expect(used.textContent).toContain("One, Two, Three and 2 moreIn no other changed file");
  });

  it("says when only some pushes are counted", () => {
    render(<UsedIn where="these pushes" names={[{ name: "Loan", uses: [use("src/Job.cs", 7)] }]} onGo={vi.fn()} />);
    expect(screen.getByRole("heading").textContent).toBe("Used in these pushes");
  });
});
