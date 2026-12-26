// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notice } from "../../../src/renderer/tour/notice.js";
import { DEFAULT_KEY_MAP } from "../../../src/shared/key-map.js";

const used = vi.fn((_id: string) => undefined);
let stop = () => undefined as void;
/** Takes keys as the app does: those here are acted on. */
let takes: string[] = [];
const app = (e: KeyboardEvent) => takes.includes(e.key) && e.preventDefault();

beforeAll(() => {
  // jsdom lays nothing out.
  Element.prototype.checkVisibility = function (this: Element) {
    return !this.closest("[hidden]");
  };
});
beforeEach(() => {
  stop = notice({ mac: true, keys: () => DEFAULT_KEY_MAP, used });
  window.addEventListener("keydown", app);
});
afterEach(() => {
  stop();
  window.removeEventListener("keydown", app);
  document.body.innerHTML = "";
  used.mockClear();
  takes = [];
});

/** Draws `html`, and gives what `at` finds in it. */
function draw(html: string, at: string): HTMLElement {
  document.body.innerHTML = html;
  const found = document.querySelector<HTMLElement>(at);
  if (!found) throw new Error(`No ${at}`);
  return found;
}

/** Presses `key` and gives what was noticed by then. */
async function press(key: string, on: Element = document.body, more: KeyboardEventInit = {}): Promise<string[]> {
  on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  await new Promise((done) => setTimeout(done));
  return used.mock.calls.map(([id]) => id);
}

describe("noticing what you use", () => {
  it("notices a key the app acts on, and none it does nothing with", async () => {
    expect(await press("k", document.body, { metaKey: true })).toEqual([]);
    takes = ["k"];
    expect(await press("k", document.body, { metaKey: true })).toEqual(["palette"]);
  });

  it("notices a key only where the feature is in sight", async () => {
    takes = ["u"];
    draw('<div class="kd-needs" hidden></div>', ".kd-needs");
    expect(await press("u")).toEqual([]);
    draw('<div class="kd-needs"></div>', ".kd-needs");
    expect(await press("u")).toEqual(["undo-an-answer"]);
  });

  it("notices keys that go one after another, by the longest that fits", async () => {
    takes = [" ", "w", "z"];
    await press(" ");
    await press("w");
    used.mockClear();
    expect(await press("z")).toEqual(["maximize-a-pane"]);
  });

  it("notices a click on a feature's control, by the name it has", () => {
    draw('<div class="kd-needs"><button>Undo <kbd>U</kbd></button></div>', "button").click();
    draw("<button>Undo</button>", "button").click();
    expect(used.mock.calls).toEqual([["undo-an-answer"]]);
  });

  it("notices a command in ⌘K and on the command line by the feature that has it", async () => {
    const palette = `<div class="kd-palette"><div class="kd-palette-find"><input></div>
      <div role="option" aria-selected="true" id="kd-palette-command-zoom-in">Zoom in</div></div>`;
    takes = ["Enter"];
    await press("Enter", draw(palette, "input"));
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("zoom"));
    used.mockClear();
    const line = draw('<input class="kd-cmd-input">', "input") as HTMLInputElement;
    line.value = "search";
    await press("Enter", line);
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("history"));
  });

  it("notices a row of Settings that you change", async () => {
    const row = '<div class="kd-settings-row"><span id="kd-row-undoWindow">Undo</span><button>5</button></div>';
    draw(row, "button").click();
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("undo-an-answer"));
  });

  it("passes on ids alone, and nothing of what you type", async () => {
    takes = ["Enter"];
    const box = draw(
      '<div class="kd-session-view"><div class="kd-composer"><textarea></textarea></div></div>',
      "textarea",
    ) as HTMLTextAreaElement;
    box.value = "!cat ~/secret.txt";
    expect(await press("Enter", box)).toEqual(["message-box", "shell-command"]);
    expect(used.mock.calls.every((args) => args.length === 1)).toBe(true);
  });

  it("notices nothing in the Tour, and nothing at all once it is stopped", async () => {
    takes = ["k"];
    const list = draw('<div class="kd-tour"><button>New worktree</button></div>', "button");
    list.click();
    expect(await press("k", list, { metaKey: true })).toEqual([]);
    stop();
    draw("<button>New worktree</button>", "button").click();
    expect(await press("k", document.body, { metaKey: true })).toEqual([]);
  });
});
