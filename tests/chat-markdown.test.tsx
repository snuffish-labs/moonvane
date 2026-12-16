// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ReplyMarkdown } from "../src/renderer/chat/Markdown.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
}

describe("ReplyMarkdown", () => {
  it("keeps raw HTML as text", () => {
    const { container } = render(<ReplyMarkdown source={'Hi <img src="x" onerror="alert(1)"> there'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain('<img src="x"');
  });

  it("drops javascript: links and opens the rest outside the app", () => {
    render(<ReplyMarkdown source="[bad](javascript:alert(1)) [good](https://example.com)" />);
    const good = screen.getByRole("link", { name: "good" });
    expect(good.getAttribute("target")).toBe("_blank");
    expect(good.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("link", { name: "bad" })?.getAttribute("href") ?? "").not.toMatch(/javascript:/i);
  });

  it("copies a code block and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<ReplyMarkdown source={"```ts\nconst a = 1;\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("const a = 1;");
    await screen.findByRole("button", { name: "Copied" });
  });

  it("says when the clipboard refuses", async () => {
    stubClipboard(() => Promise.reject(new Error("denied")));
    render(<ReplyMarkdown source={"```\nx\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByRole("button", { name: "Copy failed" });
  });

  it("previews a Markdown block rendered, with its source a tab away", async () => {
    render(<ReplyMarkdown source={"```md\n# Title\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(dialog.querySelector("h1")?.textContent).toBe("Title");
    expect(screen.getByRole("tab", { name: "Code" })).toBeTruthy();
    // Closing keeps the dialog mounted while it leaves; its tabs must not lose their root and crash the page.
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
  });

  it("previews other code as code only", async () => {
    render(<ReplyMarkdown source={"```ts\n# not a heading\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(dialog.querySelector("h1")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
