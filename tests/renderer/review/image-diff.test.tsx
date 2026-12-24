// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FileDiffView } from "../../../src/renderer/review/FileDiffView.js";
import { ReadImage } from "../../../src/renderer/review/read-image.js";

afterEach(cleanup);

const picture = (over: Partial<FileDiff> = {}): FileDiff => ({
  path: "docs/home.png",
  status: "modified",
  binary: true,
  added: 0,
  removed: 0,
  blob: "now",
  oldBlob: "was",
  hunks: [],
  ...over,
});

const show = (file: FileDiff, read = vi.fn(async (blob: string) => `bytes-${blob}`), folded = false) => {
  const onKeyDown = vi.fn();
  render(
    <ReadImage value={read}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: stands in for the review, which listens for its keys. */}
      <div onKeyDown={onKeyDown}>
        <FileDiffView file={file} folded={folded} lines={async () => []} split={false} />
      </div>
    </ReadImage>,
  );
  return { read, onKeyDown };
};
const src = (alt: string) => screen.findByAltText(alt).then((img) => img.getAttribute("src"));

it("shows a changed picture as it was and as it is, with each one's size", async () => {
  show(picture());
  expect(await src("docs/home.png, before")).toBe("data:image/png;base64,bytes-was");
  expect(await src("docs/home.png, after")).toBe("data:image/png;base64,bytes-now");
  const after = screen.getByAltText("docs/home.png, after");
  Object.defineProperties(after, { naturalWidth: { value: 1440 }, naturalHeight: { value: 900 } });
  fireEvent.load(after);
  expect(screen.getByText("After · 1440 × 900")).toBeTruthy();
  expect(document.body.textContent).not.toContain("Binary file, not shown.");
  // A picture has no lines to wrap.
  expect(screen.queryByRole("button", { name: /Wrap/ })).toBeNull();
});

it("shows a new picture and a deleted one alone", async () => {
  const { oldBlob: _, ...added } = picture({ status: "added", path: "new.JPG" });
  show(added);
  expect(await src("new.JPG")).toBe("data:image/jpeg;base64,bytes-now");
  cleanup();
  const { read } = show(picture({ status: "deleted", blob: "0".repeat(40) }));
  expect(await src("docs/home.png")).toBe("data:image/png;base64,bytes-was");
  expect(read).toHaveBeenCalledExactlyOnceWith("was");
});

it("reads nothing for a folded picture or a file that is no picture", () => {
  const { read } = show(picture(), undefined, true);
  cleanup();
  show(picture({ path: "fonts/figtree.woff2" }), read);
  expect(screen.getByText("Binary file, not shown.")).toBeTruthy();
  expect(read).not.toHaveBeenCalled();
});

it("says why a picture can't be read, or be drawn", async () => {
  show(
    picture(),
    vi.fn(async (blob: string) => {
      if (blob === "was") throw new Error("git cat-file failed");
      return "not a picture";
    }),
  );
  expect((await screen.findByRole("alert")).textContent).toContain("git cat-file failed");
  fireEvent.error(await screen.findByAltText("docs/home.png, after"));
  expect(screen.getByText("This image can't be read. The file may be damaged.")).toBeTruthy();
});

it("opens a picture at full size, and keeps its keys from the review under it", async () => {
  const { onKeyDown } = show(picture());
  await screen.findByAltText("docs/home.png, after");
  const thumb = screen.getByRole("button", { name: "View docs/home.png, after" });
  fireEvent.keyDown(thumb, { key: "v" });
  expect(onKeyDown).toHaveBeenCalledTimes(1);
  fireEvent.click(thumb);
  const close = screen.getByRole("button", { name: /Close/, hidden: true });
  fireEvent.keyDown(close, { key: "v" });
  fireEvent.keyDown(close, { key: "Escape" });
  expect(onKeyDown).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});
