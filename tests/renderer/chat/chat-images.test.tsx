// @vitest-environment jsdom
import { TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatLog } from "../../../src/renderer/chat/ChatLog.js";
import { ImagesContext } from "../../../src/renderer/chat/image-reading.js";
import type { NamedImage } from "../../../src/shared/ipc.js";
import "../../helpers/setup-ui-sdk.js";

const SUM = "/tmp/sum.png";
const ENDED = 1_000_000;
const image = (changedAt = ENDED - 1): NamedImage => ({ file: SUM, src: "data:image/png;base64,AA", changedAt });

beforeEach(() => {
  HTMLImageElement.prototype.decode = async () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
});

const asked = (info: TurnInfo): UIMessage => ({
  id: "u",
  role: "user",
  parts: [{ type: "text", content: "Show me" }],
  metadata: { [TURN_FLAG]: info },
});

/** A chat whose one turn answers with `text`; the function it returns ends the turn. */
function chat(text: string, read: (path: string) => Promise<NamedImage>, running = false) {
  const log = (runs: boolean) => (
    <ImagesContext.Provider value={read}>
      <ChatLog
        messages={[
          asked(runs ? { startedAt: 1 } : { startedAt: 1, endedAt: ENDED, end: "done" }),
          { id: "a", role: "assistant", parts: [{ type: "text", content: text }] },
        ]}
        busy={runs}
        working={runs}
        sent={0}
        onMissed={() => undefined}
        waiting={null}
        cards={null}
        onStop={() => undefined}
        onRewind={undefined}
      />
    </ImagesContext.Provider>
  );
  const view = render(log(running));
  return () => view.rerender(log(false));
}

it("shows an image Claude names in place of its path, which a click opens at full size", async () => {
  const read = vi.fn(async () => image());
  chat(`It is 275:\n\n\`\`\`\n${SUM}\n\`\`\``, read);
  const shown = await screen.findByRole("button", { name: "View sum.png" });
  expect(read).toHaveBeenCalledWith(SUM);
  expect(shown.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AA");
  expect(document.querySelector(".kd-code-block")).toBeNull();
  fireEvent.click(shown);
  expect(await screen.findByRole("dialog", { name: "sum.png" })).toBeTruthy();
});

it("shows one that the turn's title names under the title", async () => {
  chat(`Saved to \`${SUM}\``, async () => image());
  await screen.findByRole("button", { name: "View sum.png" });
  expect(document.querySelector(".kd-result")?.textContent).toBe(`Saved to ${SUM}`);
});

it("shows an answer that is only an image, without a title over it", async () => {
  chat(SUM, async () => image());
  await screen.findByRole("button", { name: "View sum.png" });
  expect(document.querySelector(".kd-result")).toBeNull();
});

it("says why one can't be shown, with all of its path", async () => {
  chat(`\`\`\`\n${SUM}\n\`\`\``, async () => {
    throw new Error("sum.png is larger than 20 MB");
  });
  expect((await screen.findByText(/is larger than/)).textContent).toBe(`${SUM} is larger than 20 MB`);
});

it("says that one the browser can't draw is damaged", async () => {
  HTMLImageElement.prototype.decode = async () => {
    throw new Error("The source image cannot be decoded.");
  };
  chat(SUM, async () => image());
  expect((await screen.findByText(/is damaged/)).textContent).toBe(`${SUM} is damaged`);
});

it("waits for one Claude names before it makes it, and reads it once the turn is over", async () => {
  let made = false;
  const read = vi.fn(async () => {
    if (!made) throw new Error("sum.png isn't there");
    return image();
  });
  const end = chat(`I'll save it to \`${SUM}\``, read, true);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  expect(screen.getByText("sum.png")).toBeTruthy();
  expect(screen.queryByText(/isn't there/)).toBeNull();
  made = true;
  end();
  expect(await screen.findByRole("button", { name: "View sum.png" })).toBeTruthy();
});

it("says when the file was written again after the answer", async () => {
  chat(SUM, async () => image(ENDED + 1));
  expect(await screen.findByText("sum.png · changed after this answer")).toBeTruthy();
});

it("opens it and copies its path from its right-click menu", async () => {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  chat(SUM, async () => image());
  const shown = await screen.findByRole("img", { name: "sum.png" });
  fireEvent.contextMenu(shown, { button: 2, clientX: 1, clientY: 1 });
  expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual([
    "Open↵",
    "Copy image",
    "Copy path",
  ]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Copy path" }));
  expect(await screen.findByText("Copied its path")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(SUM);
});

it("links to an image on the web by its name, and loads nothing", () => {
  const read = vi.fn(async () => image());
  chat("See ![The sum](https://example.com/sum.png) there.", read);
  expect(screen.getByRole("link", { name: "The sum" }).getAttribute("href")).toBe("https://example.com/sum.png");
  expect(document.querySelector("img")).toBeNull();
  cleanup();
  chat("[![Build](https://example.com/badge.svg)](https://ci.example.com/7)", read);
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["https://ci.example.com/7"]);
  expect(screen.getByRole("link", { name: "Build" })).toBeTruthy();
  expect(read).not.toHaveBeenCalled();
});
