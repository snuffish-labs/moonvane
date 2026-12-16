// @vitest-environment jsdom
import type { SlashCommandInfo } from "@kladler/core/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { Composer, matchCommands } from "../src/renderer/chat/Composer.js";
import { insideOpenFence } from "../src/renderer/chat/fences.js";
import { attachmentProblem, useAttachments } from "../src/renderer/chat/images.js";

afterEach(cleanup);

const command = (name: string, description = ""): SlashCommandInfo => ({ name, description, argumentHint: "" });
const commands = [command("review", "Review the diff"), command("compact"), command("code-review"), command("init")];

function Box({ history = [], start = "", focus = 0 }: { history?: string[]; start?: string; focus?: number }) {
  const [value, setValue] = useState(start);
  const images = useAttachments(problem);
  return (
    <Composer
      attachments={images.attachments}
      onAttach={(files) => void images.attach(files)}
      onRemoveAttachment={images.remove}
      focusSignal={focus}
      value={value}
      onChange={setValue}
      onSend={sent}
      onEscape={escaped}
      disabled={false}
      commands={commands}
      history={history}
    />
  );
}
const sent = vi.fn();
const escaped = vi.fn();
const problem = vi.fn();
afterEach(() => {
  sent.mockReset();
  escaped.mockReset();
  problem.mockReset();
});

const box = () => screen.getByLabelText("Message Claude") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const key = (k: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey", boolean>> = {}) =>
  fireEvent.keyDown(box(), { key: k, ...mods });

describe("matchCommands", () => {
  it("lists prefix matches before the rest, and only for a /token at the start", () => {
    expect(matchCommands("/re", commands).map((c) => c.name)).toEqual(["review", "code-review"]);
    expect(matchCommands("/", commands)).toHaveLength(4);
    expect(matchCommands("hi /re", commands)).toEqual([]);
  });
});

describe("insideOpenFence", () => {
  it("is true until a bare fence at least as long closes the block", () => {
    expect(insideOpenFence("Look:\n```ts\nconst a")).toBe(true);
    expect(insideOpenFence("```ts\na\n```")).toBe(false);
    expect(insideOpenFence("````\n```\n")).toBe(true);
  });
});

describe("Composer", () => {
  it("sends on Enter, and not when the box is empty", () => {
    render(<Box />);
    key("Enter");
    expect(sent).not.toHaveBeenCalled();
    type("Hello");
    key("Enter");
    expect(sent).toHaveBeenCalledWith("Hello");
  });

  it("adds a line on Shift+Enter, ⌘/Ctrl+Enter and Enter inside an open ``` block", () => {
    render(<Box />);
    type("one");
    key("Enter", { shiftKey: true });
    key("Enter", { ctrlKey: true });
    expect(box().value).toBe("one\n");
    type("```ts\nconst a = 1;");
    box().setSelectionRange(box().value.length, box().value.length);
    key("Enter");
    expect(sent).not.toHaveBeenCalled();
  });

  it("stops the turn on Escape, and lets Escape through to leave the box when there was nothing to stop", () => {
    render(<Box />);
    escaped.mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(false);
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(true);
    expect(escaped).toHaveBeenCalledTimes(2);
  });

  it("steps back through sent messages with Arrow Up and returns to the draft with Arrow Down", async () => {
    render(<Box history={["first", "second"]} />);
    type("draft");
    box().setSelectionRange(0, 0);
    key("ArrowUp");
    expect(box().value).toBe("second");
    key("ArrowUp");
    expect(box().value).toBe("first");
    key("ArrowDown");
    key("ArrowDown");
    await act(() => new Promise(requestAnimationFrame));
    expect(box().value).toBe("draft");
  });

  it("takes focus with the caret at the end when the focus signal changes, and not on the first render", () => {
    const { rerender } = render(<Box start="draft" />);
    expect(document.activeElement).not.toBe(box());
    rerender(<Box start="draft" focus={1} />);
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe("draft".length);
  });

  it("says when a ! line runs in the shell", () => {
    render(<Box start="! ls" />);
    expect(screen.getByText(/Shell mode/)).toBeTruthy();
  });
  // The slash menu's keys need a real browser: tests/visual/gallery.visual.test.ts types in the gallery's box.
});

const png = (name = "shot.png", type = "image/png") => new File([new Uint8Array([137, 80, 78, 71])], name, { type });
const paste = (files: File[], text = "") => fireEvent.paste(box(), { clipboardData: { files, getData: () => text } });

describe("pasted images", () => {
  it("attaches a pasted image as a thumbnail, sends it without text, and can remove it", async () => {
    render(<Box />);
    paste([png()]);
    await screen.findByRole("button", { name: "View Pasted image 1" });
    fireEvent.click(screen.getByRole("button", { name: "Remove pasted image 1" }));
    expect(screen.queryByRole("button", { name: "View Pasted image 1" })).toBeNull();
    paste([png()]);
    await screen.findByRole("button", { name: "View Pasted image 1" });
    key("Enter");
    expect(sent).toHaveBeenCalledWith("");
  });

  it("attaches dropped images", async () => {
    const { container } = render(<Box />);
    const frame = container.querySelector(".kd-composer");
    if (!frame) throw new Error("no message box");
    fireEvent.drop(frame, { dataTransfer: { files: [png()] } });
    await screen.findByRole("button", { name: "View Pasted image 1" });
  });

  it("says why an image can't be sent", async () => {
    render(<Box />);
    paste([png("a.bmp", "image/bmp")]);
    await waitFor(() => expect(problem).toHaveBeenCalledWith("Only PNG, JPEG, GIF and WebP images can be sent."));
    paste([png(), png(), png(), png(), png()]);
    await waitFor(() => expect(problem).toHaveBeenCalledWith("At most 4 images per message."));
    expect(screen.queryByRole("button", { name: /View Pasted image/ })).toBeNull();
  });

  it("caps the images' total size", () => {
    const big = { mimeType: "image/png", data: "x".repeat(4_600_000) };
    expect(attachmentProblem([big])).toBeNull();
    expect(attachmentProblem([big, big])).toBe("These images are too large together. Remove one.");
  });
});
