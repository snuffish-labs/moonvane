// @vitest-environment jsdom
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { ClaudeTurn } from "../../../src/renderer/chat/ClaudeTurn.js";
import { FileLinkContext } from "../../../src/renderer/chat/Markdown.js";
import { SurfaceLinksContext } from "../../../src/renderer/chat/surface-links.js";
import { toolResults } from "../../../src/renderer/chat/turn.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";

afterEach(cleanup);

const said = (content: string): MessagePart => ({ type: "text", content });
const call = (id: string, name: string, input: Record<string, unknown>, content = "", failed = false) =>
  [
    { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content, state: failed ? "error" : "complete" },
  ] as MessagePart[];
const edit = (id: string, before: string, after: string) =>
  call(id, "Edit", { file_path: "/w/src/vat.ts", old_string: before, new_string: after }, "updated");
const PARTS = [
  ...call("r", "Read", { file_path: "/w/a.ts" }, "1 a"),
  ...edit("e1", "round(a)", "vat(a)"),
  said("Now the tests.\n\nThey fail first."),
  ...call("t", "Bash", { command: "npm test" }, "Exit code 1\n 2 failed", true),
  ...edit("e2", "sum(b)", "total(b)"),
  said("Done."),
];

const opened = vi.fn(async (_path: string, _line: number | null) => undefined);
function turn(parts = PARTS) {
  const messages: UIMessage[] = [{ id: "m", role: "assistant", parts }];
  return render(
    <FileLinkContext.Provider value={opened}>
      <ClaudeTurn messages={messages} results={toolResults(messages)} live={false} result={null} />
    </FileLinkContext.Provider>,
  );
}
const row = (name: string) => screen.getByRole("button", { name });
const peek = () => screen.getByRole("dialog", { name: "The step" });
const press = (key: string) => {
  const body = peek().querySelector('[tabindex="0"]');
  if (body) fireEvent.keyDown(body, { key });
};

it("opens a row's step at the row, with what came back", () => {
  turn();
  fireEvent.click(row("npm test"));
  expect(peek().textContent).toContain("Exit code 1\n 2 failed");
  expect(peek().textContent).toContain("Step 3 of 4");
  expect(row("npm test").getAttribute("aria-expanded")).toBe("true");
});

it("gives the focus back to the row", () => {
  turn();
  fireEvent.click(row("npm test"));
  fireEvent.click(within(peek()).getByRole("button", { name: /^Close/ }));
  expect(document.activeElement).toBe(row("npm test"));
});

it("goes on to the steps before and after with K and J, also those with no row", () => {
  turn();
  fireEvent.click(row("npm test"));
  press("j");
  expect(peek().textContent).toContain("-sum(b)\n+total(b)");
  press("k");
  press("k");
  press("k");
  expect(peek().textContent).toContain("1 a");
  expect(within(peek()).getByRole<HTMLButtonElement>("button", { name: /^Previous/ }).disabled).toBe(true);
});

it("shows every edit of a file that was edited several times", () => {
  turn();
  fireEvent.click(row("vat.ts"));
  expect(peek().textContent).toContain("-round(a)\n+vat(a)");
  expect(peek().textContent).toContain("-sum(b)\n+total(b)");
  expect(peek().textContent).toContain("2 of 4 steps");
  press("k");
  expect(peek().textContent).toContain("Step 1 of 4");
});

it("copies what the step gave back", async () => {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel", clipboard: { writeText } });
  turn();
  fireEvent.click(row("npm test"));
  const head = peek().querySelector("header");
  if (!head) throw new Error("The popup has no head");
  fireEvent.click(within(head).getByRole("button", { name: "Copy" }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith("Exit code 1\n 2 failed");
  expect(await within(head).findByRole("button", { name: "Copied" })).toBeTruthy();
  vi.unstubAllGlobals();
});

it("opens the file from its name, and says why it couldn't", async () => {
  opened.mockRejectedValueOnce(new Error("it isn't a file"));
  turn();
  fireEvent.click(row("vat.ts"));
  fireEvent.click(within(peek()).getByRole("button", { name: "Open /w/src/vat.ts in Antigravity" }));
  expect(opened).toHaveBeenCalledExactlyOnceWith("/w/src/vat.ts", null);
  expect((await within(peek()).findByRole("alert")).textContent).toContain("it isn't a file");
});

it("offers the step, all of them and the file on a right-click of a row", async () => {
  turn();
  const menu = async (name: string) => {
    fireEvent.contextMenu(row(name));
    const items = within(await screen.findByRole("menu", { name })).getAllByRole("menuitem");
    return (label: string) => {
      const item = items.find((i) => i.textContent === label);
      if (item) fireEvent.click(item);
      return items.map((i) => i.textContent);
    };
  };
  expect((await menu("vat.ts"))("Open file")).toEqual(["Open", "All steps", "Open file"]);
  expect(opened).toHaveBeenLastCalledWith("/w/src/vat.ts", null);
  expect((await menu("npm test"))("Open")).toEqual(["Open", "All steps"]);
  await waitFor(() => expect(peek().textContent).toContain("Step 3 of 4"));
  press("j");
  expect(peek().textContent).toContain("Step 4 of 4");
  press("k");
  (await menu("npm test"))("All steps");
  expect(screen.getByRole("dialog", { name: "What this turn did" }).textContent).toContain("Step 3 of 4");
});

it("stays open from its menu, where the window brings back a focus that is lost", async () => {
  const end = keepFocus();
  const { container } = render(<main tabIndex={-1} />);
  const messages: UIMessage[] = [{ id: "m", role: "assistant", parts: PARTS }];
  render(<ClaudeTurn messages={messages} results={toolResults(messages)} live={false} result={null} />, {
    container: container.querySelector("main") ?? container,
  });
  fireEvent.contextMenu(row("npm test"));
  const open = await screen.findByRole("menuitem", { name: "Open" });
  act(() => open.focus());
  fireEvent.click(open);
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(peek().contains(document.activeElement)).toBe(true);
  end();
});

it("goes on to the same step among all of them", () => {
  turn();
  fireEvent.click(row("npm test"));
  fireEvent.click(within(peek()).getByRole("button", { name: "All steps" }));
  const all = screen.getByRole("dialog", { name: "What this turn did" });
  expect(all.querySelector('[aria-current="true"]')?.textContent).toBe("✗Rannpm test2 failed");
  expect(screen.queryByRole("dialog", { name: "The step" })).toBeNull();
});

it("leaves the row of an open screen to show it", () => {
  const show = vi.fn();
  const parts = call("s", "mcp__kladler_ui__surface_open", { dsl: 'surface "vat" title="VAT" {}' });
  const messages: UIMessage[] = [{ id: "m", role: "assistant", parts }];
  render(
    <SurfaceLinksContext.Provider value={{ open: new Set(["vat"]), show }}>
      <ClaudeTurn messages={messages} results={toolResults(messages)} live={false} result={null} />
    </SurfaceLinksContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Show VAT" }));
  expect(show).toHaveBeenCalledExactlyOnceWith("vat");
  expect(screen.queryByRole("dialog")).toBeNull();
});
