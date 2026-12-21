// @vitest-environment jsdom
import { BASH_FLAG, type BashResult, NOTICE_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import "./setup-ui-sdk.js";
import { splitFences } from "../src/renderer/chat/fences.js";
import { SessionNote, UserMessage } from "../src/renderer/chat/UserMessage.js";

afterEach(cleanup);

const you = (parts: MessagePart[]): UIMessage => ({ id: "u", role: "user", parts });
const note = (metadata: Record<string, unknown>, content = ""): UIMessage => ({
  id: "n",
  role: "system",
  parts: [{ type: "text", content }],
  metadata,
});
const bash = (result: Partial<BashResult>) =>
  note({ [BASH_FLAG]: { command: "ls", output: "", exitCode: 0, timedOut: false, ...result } });

describe("splitFences", () => {
  it("splits text and ``` blocks, dropping the fence lines", () => {
    expect(splitFences("Look:\n```ts\nconst a = 1;\n```\nThanks")).toEqual([
      { kind: "text", text: "Look:" },
      { kind: "code", lang: "ts", code: "const a = 1;" },
      { kind: "text", text: "Thanks" },
    ]);
  });

  it("closes only on a bare fence at least as long, and runs an open block to the end", () => {
    expect(splitFences("````md\n```js\nx\n```\n````")).toEqual([{ kind: "code", lang: "md", code: "```js\nx\n```" }]);
    expect(splitFences("```\nstill open")).toEqual([{ kind: "code", lang: null, code: "still open" }]);
  });
});

describe("UserMessage", () => {
  it("keeps the user's text as typed, with no Markdown", () => {
    const { container } = render(<UserMessage message={you([{ type: "text", content: "**not bold** <b>x</b>" }])} />);
    expect(container.querySelector("strong, b")).toBeNull();
    expect(container.textContent).toBe("**not bold** <b>x</b>");
  });

  it("shows their ``` blocks in the code view, with Copy and Open", () => {
    render(<UserMessage message={you([{ type: "text", content: "Fix:\n```ts\nlet a;\n```" }])} />);
    fireEvent.click(screen.getByRole("button", { name: "1 more paragraph" }));
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Open/ })).toBeTruthy();
  });

  it("marks a ! command", () => {
    const { container } = render(<UserMessage message={you([{ type: "text", content: "! ls" }])} />);
    expect(container.querySelector("[data-command]")).not.toBeNull();
  });

  it("opens a pasted image full size and closes it again", async () => {
    const image: MessagePart = { type: "image", source: { type: "data", mimeType: "image/png", value: "AAAA" } };
    render(<UserMessage message={you([image, { type: "text", content: "This one" }])} />);
    fireEvent.click(screen.getByRole("button", { name: "View Image 1" }));
    const viewer = await screen.findByRole("dialog", { name: "Image 1" });
    expect(viewer.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("SessionNote", () => {
  it("shows a command's output, and says when there was none", () => {
    const { container, rerender } = render(<SessionNote message={bash({ output: "a.txt" })} />);
    expect(container.textContent).toBe("a.txt");
    expect(container.querySelector("[data-failed]")).toBeNull();
    rerender(<SessionNote message={bash({})} />);
    expect(container.textContent).toBe("(no output)");
  });

  it("says why a command failed", () => {
    const cases: [Partial<BashResult>, string][] = [
      [{ exitCode: 2 }, "exit code 2"],
      [{ exitCode: null }, "did not run to the end"],
      [{ exitCode: null, timedOut: true }, "stopped after 2 minutes"],
    ];
    for (const [result, problem] of cases) {
      const { container, unmount } = render(<SessionNote message={bash(result)} />);
      expect(container.querySelector("[data-failed]")?.textContent).toContain(problem);
      unmount();
    }
  });

  it("shows a notice, and nothing for other session messages", () => {
    const { container, rerender } = render(<SessionNote message={note({ [NOTICE_FLAG]: true }, "Stopped.")} />);
    expect(container.textContent).toBe("Stopped.");
    rerender(<SessionNote message={note({}, "internal")} />);
    expect(container.textContent).toBe("");
  });
});
