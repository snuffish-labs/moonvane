import { describe, expect, it } from "vitest";
import { addFiles, FILE_CAPS, fileToAttach, splitFiles, withFiles } from "../../../src/renderer/chat/files.js";
import { gistOf, splitNotes, withNotes } from "../../../src/renderer/chat/notes.js";
import { bashCommand } from "../../../src/renderer/session/session-client.js";

const file = (name: string, bytes = 3) => new File([new Uint8Array(bytes)], name);
const at = (path: string) => () => path;

describe("a message with files", () => {
  it("is only your words without any", () => {
    expect(withFiles("Go on.", [])).toBe("Go on.");
  });

  it("gives Claude your words, then each file's full path", () => {
    expect(withFiles("Why does it fail?", ["/work/build.log", "/Users/k/spec 2.pdf"])).toBe(
      "Why does it fail?\n\nFiles I attached, by their full paths; read them as you need them:\n- /work/build.log\n- /Users/k/spec 2.pdf",
    );
  });

  it.each([
    ["words", "Look at these."],
    ["files alone", ""],
    ["a list of your own", "Steps:\n- one\n- two"],
  ])("reads back as it was written: %s", (_, words) => {
    expect(splitFiles(withFiles(words, ["/a/one.txt", "/b/two.pdf"]))).toEqual({
      words,
      files: ["/a/one.txt", "/b/two.pdf"],
    });
  });

  it("keeps its files under words that leave a code block open", () => {
    expect(splitFiles(withFiles("```\ncode", ["/a.txt"]))).toEqual({ words: "```\ncode\n```", files: ["/a.txt"] });
  });

  it("reads files and notes back from one message", () => {
    const message = withNotes(withFiles("Hi", ["/a.txt"]), [{ quote: "Stripe", text: "Why?" }]);
    const { words, notes } = splitNotes(message);
    expect(notes).toEqual([{ quote: "Stripe", text: "Why?" }]);
    expect(splitFiles(words)).toEqual({ words: "Hi", files: ["/a.txt"] });
    expect(gistOf(message)).toBe("Hi");
    expect(gistOf(withFiles("", ["/work/build.log"]))).toBe("build.log");
  });

  it("goes to Claude, not to the shell, when it starts with !", () => {
    expect(bashCommand(withFiles("! ls", ["/a.txt"]))).toBeNull();
    expect(bashCommand("! ls")).toBe("ls");
  });
});

describe("attaching a file", () => {
  it("takes its path and size", async () => {
    await expect(fileToAttach(file("build.log", 42), at("/work/build.log"))).resolves.toEqual({
      path: "/work/build.log",
      size: 42,
    });
  });

  it("says why a file can't go", async () => {
    await expect(fileToAttach(file("page.html"), at(""))).rejects.toThrow(
      "page.html isn't a file on disk, so Claude can't read it.",
    );
    const big = { name: "dump.bin", size: FILE_CAPS.bytes + 1, slice: () => new Blob() } as unknown as File;
    await expect(fileToAttach(big, at("/dump.bin"))).rejects.toThrow(
      "dump.bin is too large to attach. Files can be at most 32 MB.",
    );
    const folder = {
      name: "src",
      size: 96,
      slice: () => ({ arrayBuffer: () => Promise.reject(new Error("NotReadableError")) }),
    } as unknown as File;
    await expect(fileToAttach(folder, at("/work/src"))).rejects.toThrow(
      "Couldn't read src. Only files can be attached, not folders.",
    );
  });

  it("adds each path once, up to the most a message carries", () => {
    const a = { path: "/a.txt", size: 1 };
    const b = { path: "/b.txt", size: 2 };
    expect(addFiles([a], [a, b, b])).toEqual({ list: [a, b] });
    const many = Array.from({ length: FILE_CAPS.files }, (_, i) => ({ path: `/${i}.txt` }));
    expect(addFiles(many, [a])).toEqual({ problem: "At most 10 files per message." });
  });
});
