// @vitest-environment jsdom
import type { SlashCommandInfo } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rightClick } from "../../helpers/right-click.js";
import "../../helpers/setup-ui-sdk.js";
import { Composer, matchCommands } from "../../../src/renderer/chat/Composer.js";
import { parseComposerDoc, serializeComposerDoc } from "../../../src/renderer/chat/composer-editor.js";
import { insideOpenFence, splitInlineCode } from "../../../src/renderer/chat/fences.js";
import { namedFiles } from "../../../src/renderer/chat/file-names.js";
import { attachmentProblem, useAttachments } from "../../../src/renderer/chat/images.js";
import type { ReadFiles } from "../../../src/renderer/chat/use-file-names.js";

afterEach(cleanup);

const command = (name: string, description = ""): SlashCommandInfo => ({ name, description, argumentHint: "" });
const commands = [command("review", "Review the diff"), command("compact"), command("code-review"), command("init")];

interface BoxProps {
  history?: string[];
  start?: string;
  focus?: number;
  queued?: { id: string; text: string }[];
  holdingPhase?: number | null;
  readFiles?: ReadFiles;
  emptySend?: string;
  held?: boolean;
}
function Box(props: BoxProps) {
  const { history = [], start = "", focus = 0, queued = [], holdingPhase = null } = props;
  const [value, setValue] = useState(start);
  const images = useAttachments(problem);
  return (
    <Composer
      attachments={images.attachments}
      onAttach={(files) => void images.attach(files)}
      onRemoveAttachment={images.remove}
      onReplaceAttachment={(id, file) => void images.replace(id, file)}
      focusSignal={focus}
      value={value}
      onChange={setValue}
      onSend={sent}
      onEscape={escaped}
      disabled={false}
      held={props.held ?? false}
      emptySend={props.emptySend}
      oneLine={false}
      errors={[]}
      queued={queued}
      holdingPhase={holdingPhase}
      onSendNow={sentNow}
      onDelete={deleted}
      commands={commands}
      history={history}
      readFiles={props.readFiles}
    />
  );
}
const sent = vi.fn();
const escaped = vi.fn();
const sentNow = vi.fn();
const deleted = vi.fn();
const problem = vi.fn();
afterEach(() => {
  sent.mockReset();
  escaped.mockReset();
  sentNow.mockReset();
  deleted.mockReset();
  problem.mockReset();
});

// The open list of files or commands has the box's label too.
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Claude", { selector: "textarea" });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const key = (k: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey" | "repeat", boolean>> = {}) =>
  fireEvent.keyDown(box(), { key: k, ...mods });

describe("matchCommands", () => {
  it("lists the best matches first, by runs and word starts, and only for a /token at the start", () => {
    expect(matchCommands("/re", commands).map((c) => c.name)).toEqual(["review", "code-review"]);
    expect(matchCommands("/cr", commands).map((c) => c.name)).toEqual(["code-review"]);
    expect(matchCommands("/", commands)).toHaveLength(4);
    expect(matchCommands("hi /re", commands)).toEqual([]);
  });

  it("lists every match, however many there are", () => {
    const many = Array.from({ length: 150 }, (_, i) => command(`skill-${i}`));
    expect(matchCommands("/", many)).toEqual(many);
    expect(matchCommands("/skill", many)).toHaveLength(150);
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

  it("allows empty Enter with a quiet button when emptySend is set, switching to primary Send when typing", () => {
    const { rerender } = render(<Box emptySend="Open" />);
    const open = screen.getByRole<HTMLButtonElement>("button", { name: /^Open/ });
    expect([open.disabled, open.dataset.variant]).toEqual([false, "quiet"]);
    key("Enter");
    expect(sent).toHaveBeenCalledExactlyOnceWith("");
    type("Hello");
    const send = screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ });
    expect([send.disabled, send.dataset.variant]).toEqual([false, "primary"]);
    type("");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Open/ }).dataset.variant).toBe("quiet");
    rerender(<Box emptySend="Open" held />);
    sent.mockClear();
    key("Enter");
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Open/ }).disabled).toBe(true);
  });

  it("doesn't send what stands in it with an Enter still held from opening the chat", () => {
    render(<Box />);
    type("Hello");
    key("Enter", { repeat: true });
    expect(sent).not.toHaveBeenCalled();
    expect(box().value).toBe("Hello");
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

  it("sends with Send as with Enter, which is off when there is nothing to send, and keeps focus in the box", () => {
    render(<Box />);
    const send = screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ });
    expect(send.disabled).toBe(true);
    type("  ");
    expect(send.disabled).toBe(true);
    type("Hello");
    fireEvent.click(send);
    expect(sent).toHaveBeenCalledWith("Hello");
    expect(document.activeElement).toBe(box());
  });

  it("says in words when a ! line runs in the shell, and its button is Run", () => {
    render(<Box start="! ls" />);
    expect(screen.getByText("Shell mode. Runs in the session folder, and Claude sees the output.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Run/ }));
    expect(sent).toHaveBeenCalledWith("! ls");
  });

  it("stands queued messages over the box, oldest first, and Send now sends the right one", () => {
    const queued = [
      { id: "q1", text: "Also fix the tests" },
      { id: "q2", text: "" },
    ];
    render(<Box queued={queued} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".kd-queued-words")?.textContent)).toEqual([
      "Also fix the tests",
      "Pasted images",
    ]);
    expect(rows[1]?.compareDocumentPosition(box())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(screen.getAllByRole("button", { name: "Send now" })[1] as HTMLElement);
    expect(sentNow.mock.calls).toEqual([["q2"]]);
  });

  it("deletes the right queued message, and puts the focus in the box", () => {
    render(
      <Box
        queued={[
          { id: "q1", text: "Also fix the tests" },
          { id: "q2", text: "push" },
        ]}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[1] as HTMLElement);
    expect(deleted.mock.calls).toEqual([["q2"]]);
    expect(sentNow).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(box());
  });
  // The slash menu's keys need a real browser: tests/visual/gallery.visual.test.ts types in the gallery's box.
});

const png = (name = "shot.png", type = "image/png") => new File([new Uint8Array([137, 80, 78, 71])], name, { type });
const paste = (files: File[], text = "") => fireEvent.paste(box(), { clipboardData: { files, getData: () => text } });

describe("@ in the message box", () => {
  const SHOP = { folder: "/work/shop", paths: ["README.md", "src/total.ts", "src/total.test.ts", "docs/my notes.md"] };
  const readFiles = vi.fn(async () => ({
    files: namedFiles([SHOP], new Set(["/work/shop/src/total.test.ts"]), SHOP.folder),
    problems: [] as string[],
  }));
  afterEach(() => readFiles.mockClear());
  /** Typed in the box, where the caret then stands. */
  const write = (text: string) => {
    act(() => box().focus());
    fireEvent.input(box(), { target: { value: text, selectionStart: text.length, selectionEnd: text.length } });
  };
  const rows = () => screen.queryAllByRole("option").map((row) => row.textContent);

  it("reads the files once an @ starts a word, and lists those it could mean, the changed ones first", async () => {
    render(<Box readFiles={readFiles} />);
    write("me@shop");
    expect(readFiles).not.toHaveBeenCalled();
    write("Does @t");
    await waitFor(() => expect(rows()).toEqual(["total.test.tssrcchanged here", "total.tssrc"]));
    write("Does @to");
    expect(readFiles).toHaveBeenCalledOnce();
    write("Does @doc");
    await waitFor(() => expect(rows()).toEqual(["docs/folder", "my notes.mddocs"]));
    write("Does @zzz");
    await waitFor(() => expect(rows()).toEqual([]));
    key("Enter");
    expect(sent).toHaveBeenCalledWith("Does @zzz");
  });

  it("writes the picked one's path, in quotes when it has a space", async () => {
    render(<Box readFiles={readFiles} />);
    write("Read @not");
    fireEvent.click(await screen.findByRole("option", { name: /my notes/ }));
    expect(box().value).toBe('Read @"docs/my notes.md" ');
    expect(sent).not.toHaveBeenCalled();
  });

  it("opens for a file that is new since the last @, once the files are read again", async () => {
    const [none, some] = [[], ["invoice.ts"]].map((paths) => ({
      files: namedFiles([{ folder: "/w", paths }], new Set(), "/w"),
      problems: ["Can't list the files in /gone"],
    }));
    if (!none || !some) throw new Error("No answers");
    readFiles.mockResolvedValueOnce(none).mockResolvedValueOnce(some);
    render(<Box readFiles={readFiles} />);
    write("@inv");
    expect((await screen.findByRole("alert")).textContent).toBe("Can't list the files in /gone");
    write("@inv ");
    write("@inv @inv");
    await waitFor(() => expect(rows()).toEqual(["invoice.ts"]));
  });

  it("lists none in a shell line or a code block, where an @ is something else", async () => {
    render(<Box readFiles={readFiles} />);
    write("!npm i @t");
    write("```ts\n@t");
    await act(async () => undefined);
    expect(rows()).toEqual([]);
    expect(readFiles).not.toHaveBeenCalled();
  });

  it("says why the files can't be listed, until the next @ lists them", async () => {
    readFiles.mockRejectedValueOnce(new Error("git ls-files failed"));
    render(<Box readFiles={readFiles} />);
    write("@t");
    expect((await screen.findByRole("alert")).textContent).toBe("Can't list the files for @: git ls-files failed");
    write("@t ");
    write("@t @");
    await waitFor(() => expect(rows()).not.toEqual([]));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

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

  it("sends a ! line to Claude while an image is attached, and says so", async () => {
    render(<Box start="! npm test" />);
    expect(screen.getByRole("button", { name: /^Run/ })).toBeTruthy();
    paste([png()]);
    await screen.findByRole("button", { name: "View Pasted image 1" });
    expect(screen.queryByText(/Shell mode/)).toBeNull();
    expect(screen.queryByText("! shell")).toBeNull();
    expect(screen.getByRole("button", { name: /^Send/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove pasted image 1" }));
    expect(screen.getByText(/Shell mode/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Run/ })).toBeTruthy();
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

  it("opens a pasted image to draw on with Pen and Arrow, and sends the drawn image in its place", async () => {
    // jsdom has no canvas: record the lines drawn, and hand back a PNG of known bytes.
    const lines: string[] = [];
    const g = new Proxy({} as Record<string | symbol, unknown>, {
      get: (target, name) =>
        name in target
          ? target[name]
          : (...args: number[]) => {
              if (name === "lineTo" || name === "moveTo") lines.push(`${String(name)} ${args.join(",")}`);
            },
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(g as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,ZHJhd24=");
    // A busy page keeps `toBlob` waiting, which Done must not.
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(() => undefined);
    render(<Box />);
    paste([png("a.png"), png("b.png")]);
    await screen.findByRole("button", { name: "View Pasted image 2" });
    const thumb = (n: number) =>
      screen.getByRole("button", { name: `View Pasted image ${n}` }).querySelector("img")?.src;
    const before = [thumb(1), thumb(2)];
    fireEvent.click(screen.getByRole("button", { name: "View Pasted image 1" }));
    const dialog = await screen.findByRole("dialog", { name: "Pasted image 1" });
    // Shown at half its size from the dialog's top left, as jsdom lays nothing out.
    const img = dialog.querySelector(".kd-image-draw > img") as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 800 });
    Object.defineProperty(img, "naturalHeight", { value: 600 });
    img.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    fireEvent.load(img);
    const stage = img.parentElement as HTMLElement;
    const drag = (from: [number, number], to: [number, number]) => {
      fireEvent.pointerDown(stage, { button: 0, clientX: from[0], clientY: from[1], pointerId: 1 });
      fireEvent.pointerMove(stage, { clientX: to[0], clientY: to[1], pointerId: 1 });
      fireEvent.pointerUp(stage, { clientX: to[0], clientY: to[1], pointerId: 1 });
    };
    drag([10, 10], [50, 10]);
    expect(dialog.querySelectorAll("polyline")).toHaveLength(1);
    // jsdom isn't a Mac, so ⌘ is Ctrl here, and Meta+A must not switch to Arrow.
    fireEvent.keyDown(img, { key: "z", ctrlKey: true });
    expect(dialog.querySelectorAll("polyline")).toHaveLength(0);
    fireEvent.keyDown(img, { key: "a", metaKey: true });
    expect(screen.getByRole("radio", { name: /Arrow/ }).getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(img, { key: "a" });
    expect(screen.getByRole("radio", { name: /Arrow/ }).getAttribute("aria-checked")).toBe("true");
    drag([100, 100], [150, 100]);
    fireEvent.keyDown(img, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(thumb(1)).toBe("data:image/png;base64,ZHJhd24="));
    // The arrow in the image's own pixels: its shaft, then its head's two lines meeting at the tip.
    expect(lines.slice(0, 2)).toEqual(["moveTo 200,200", "lineTo 300,200"]);
    expect(thumb(1)).not.toBe(before[0]);
    expect(thumb(2)).toBe(before[1]);
    // Cancel keeps the image as it was.
    fireEvent.click(screen.getByRole("button", { name: "View Pasted image 2" }));
    drag([10, 10], [50, 10]);
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(thumb(2)).toBe(before[1]);
    vi.restoreAllMocks();
  });

  it("caps the images' total size", () => {
    const big = { mimeType: "image/png", data: "x".repeat(4_600_000) };
    expect(attachmentProblem([big])).toBeNull();
    expect(attachmentProblem([big, big])).toBe("These images are too large together. Remove one.");
  });

  it("sends or deletes a queued message from its right-click menu", async () => {
    const queued = [
      { id: "q1", text: "First" },
      { id: "q2", text: "Second" },
    ];
    render(<Box queued={queued} />);
    const second = screen.getByText("Second").closest("li") as Element;
    let menu = await rightClick(second, /^Your queued message$/);
    expect(menu.rows).toEqual(["Send now", "Delete"]);
    menu.pick(/^Send now/);
    expect(sentNow).toHaveBeenCalledExactlyOnceWith("q2");
    menu = await rightClick(second, /^Your queued message$/);
    menu.pick(/^Delete/);
    expect(deleted).toHaveBeenCalledExactlyOnceWith("q2");
  });

  it("says when the phase handoff waits for a queued message", () => {
    const kept = { id: "q2", text: "From before MoonVane closed", held: true } as const;
    render(<Box queued={[{ id: "q1", text: "No BOM in CSV." }, kept]} holdingPhase={2} />);
    expect(screen.getAllByText("Queued · Phase 2 handoff waits until Claude answers this")).toHaveLength(1);
    expect(screen.getByText("Not sent yet")).toBeTruthy();
  });
});

describe("inline and fenced code snippets in the message box", () => {
  it("splits single-line inline code spans and respects matching backtick counts", () => {
    expect(splitInlineCode("Check `useRecall` here")).toEqual([
      { kind: "text", text: "Check " },
      { kind: "code", code: "useRecall" },
      { kind: "text", text: " here" },
    ]);
    expect(splitInlineCode("Use `` `tick` `` safely")).toEqual([
      { kind: "text", text: "Use " },
      { kind: "code", code: "`tick`" },
      { kind: "text", text: " safely" },
    ]);
    expect(splitInlineCode("unclosed `span\nnext line`")).toEqual([
      { kind: "text", text: "unclosed `span\nnext line`" },
    ]);
  });

  it("round-trips plain text, inline code, and fenced code blocks through the composer document", () => {
    const sample = "Check `useRecall` in Composer.tsx:\n```ts\nif (!newline) {\n  return;\n}\n```\nThanks";
    expect(serializeComposerDoc(parseComposerDoc(sample))).toBe(sample);
    expect(serializeComposerDoc(parseComposerDoc("! echo `date`", true))).toBe("! echo `date`");
  });

  it("renders live inline code pills and Direction D code blocks with language edit and remove", async () => {
    const initial = "Check `useRecall` in Composer.tsx:\n```ts\nif (!newline) {\n  return;\n}\n```";
    const { container } = render(<Box start={initial} />);
    await waitFor(() => expect(container.querySelector(".kd-composer-rich")).toBeTruthy());
    expect(container.querySelector(".kd-composer-inline")?.textContent).toBe("useRecall");
    expect(container.querySelector(".kd-composer-code")).toBeTruthy();
    expect(container.querySelector(".kd-composer-code-lines")?.textContent).toBe("3 lines");

    fireEvent.click(container.querySelector(".kd-composer-code-lang") as HTMLButtonElement);
    const langInput = screen.getByLabelText<HTMLInputElement>("Code block language");
    fireEvent.change(langInput, { target: { value: "rs" } });
    fireEvent.keyDown(langInput, { key: "Enter" });
    expect(container.querySelector(".kd-composer-code-lang")?.textContent).toBe("rs");

    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(sent).toHaveBeenCalledWith("Check `useRecall` in Composer.tsx:\n```rs\nif (!newline) {\n  return;\n}\n```");

    fireEvent.click(screen.getByRole("button", { name: "Remove code block" }));
    expect(container.querySelector(".kd-composer-code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(sent).toHaveBeenLastCalledWith("Check `useRecall` in Composer.tsx:");
  });

  it("inserts a newline instead of sending when Enter is pressed inside an unclosed ``` fence", async () => {
    const { container } = render(<Box start={"```\nls /re"} focus={1} />);
    await waitFor(() => expect(container.querySelector(".kd-composer-rich")).toBeTruthy());
    const rich = container.querySelector(".kd-composer-rich") as HTMLElement;
    fireEvent.keyDown(rich, { key: "Enter" });
    expect(sent).not.toHaveBeenCalled();
    expect([...rich.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["```", "ls /re", ""]);
  });

  it("keeps shell mode plain even when the command contains backticks", async () => {
    const { container } = render(<Box start="! echo `date`" />);
    await act(async () => undefined);
    expect(container.querySelector(".kd-composer-rich")).toBeNull();
    expect(container.querySelector(".kd-composer-inline")).toBeNull();
  });

  it("uses the active provider's name in placeholder, aria-label, shell hint, and queued messages", () => {
    render(
      <Composer
        provider="antigravity"
        attachments={[]}
        onAttach={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onReplaceAttachment={vi.fn()}
        focusSignal={0}
        value="! ls"
        onChange={vi.fn()}
        onSend={vi.fn()}
        onEscape={() => false}
        disabled={false}
        oneLine={false}
        errors={[]}
        queueWaits="start"
        queued={[{ id: "q1", text: "Check tests" }]}
        onSendNow={null}
        onDelete={vi.fn()}
        commands={[]}
        history={[]}
      />,
    );
    const input = screen.getByLabelText<HTMLTextAreaElement>("Message Antigravity", { selector: "textarea" });
    expect(input.placeholder).toBe("Message Antigravity");
    expect(screen.getByText("Shell mode. Runs in the session folder, and Antigravity sees the output.")).toBeTruthy();
    expect(screen.getByText("Queued, goes in when Antigravity is ready")).toBeTruthy();
  });
});
