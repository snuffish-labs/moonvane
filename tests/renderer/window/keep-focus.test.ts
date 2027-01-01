// @vitest-environment jsdom
// The window's rule for a focus that is lost (plan AR, FB1): what had it leaves the page, and the browser drops it on
// <body>, where no key does anything.
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { focusIn, keepFocus } from "../../../src/renderer/window/focus.js";

/** Whether the element with the focus shows, as the browser says after each scroll. */
let show: (shows: boolean) => void;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(say: (entries: { isIntersecting: boolean }[]) => void) {
        show = (isIntersecting) => say([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  document.body.innerHTML = `
    <main tabindex="-1">
      <section>
        <ul id="one"><li><button id="a" data-view-focus>A</button></li><li><button id="b">B</button></li></ul>
        <ul id="two"></ul>
      </section>
    </main>`;
  // The view takes it before the window comes to the rule.
  $("a").focus();
  return keepFocus();
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const $ = (id: string) => document.getElementById(id) as HTMLElement;
/** Focuses `id`, takes `gone` (the element itself unless told) out of the page, and names what has the focus then. */
async function without(id: string, gone = $(id)): Promise<string> {
  $(id).focus();
  gone.remove();
  await Promise.resolve();
  const at = document.activeElement;
  return at?.id || at?.tagName.toLowerCase() || "nothing";
}

it("gives the focus of a row that goes to the view's picked one", async () => {
  expect(await without("b")).toBe("a");
});

it("leaves it on a row that only moved to another group", async () => {
  $("b").focus();
  $("two").append($("b"));
  await Promise.resolve();
  expect(document.activeElement).toBe($("b"));
});

it("goes to the nearest target, or to what is marked to take it before that", async () => {
  $("two").innerHTML = `<li><button id="c">C</button></li><li><button id="d" data-view-focus>D</button></li>`;
  expect(await without("c")).toBe("d");
  $("one").insertAdjacentHTML(
    "beforeend",
    `<li id="fold" tabindex="-1" data-focus-back><button id="e">E</button></li>`,
  );
  expect(await without("e")).toBe("fold");
});

it("passes over a target in a view that has stepped aside", async () => {
  $("one").hidden = true;
  $("two").innerHTML = `<li><button id="c">C</button></li>`;
  expect(await without("c")).toBe("main");
});

it("passes over a target in the view React keeps behind Settings", async () => {
  $("one").style.setProperty("display", "none", "important");
  $("two").innerHTML = `<li><button id="c">C</button></li>`;
  expect(await without("c")).toBe("main");
});

it("goes to no message box, unless it is the one that had it, drawn anew", async () => {
  $("a").remove();
  $("two").innerHTML = `<textarea id="box" data-view-focus></textarea><input id="field">`;
  expect(await without("b")).toBe("main");
  expect(await without("field")).toBe("main");
  $("box").focus();
  $("two").innerHTML = `<textarea id="new-box" data-view-focus></textarea>`;
  await Promise.resolve();
  expect(document.activeElement).toBe($("new-box"));
});

it("stays in the sidebar, on the row of the shown view, and goes from a bar into the view", async () => {
  document.body.innerHTML = `
    <div>
      <nav class="kd-sidebar"><button id="shown" aria-current="true">1</button><button id="other">2</button></nav>
      ${document.body.innerHTML}
      <footer><button id="undo">Undo</button></footer>
    </div>`;
  expect(await without("other")).toBe("shown");
  expect(await without("undo")).toBe("a");
});

it("keeps a row in sight, and leaves what it stood in where you were reading it", async () => {
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  onTestFinished(() => focus.mockRestore());
  await without("b");
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: false });
  await without("a");
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
});

it("doesn't scroll back to what you scrolled away from, nor go to the part it was in", async () => {
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  onTestFinished(() => focus.mockRestore());
  $("b").focus();
  show(false);
  $("b").remove();
  await Promise.resolve();
  expect(document.activeElement).toBe($("a"));
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  $("two").innerHTML = `<li id="part" tabindex="-1" data-focus-back><button id="c">C</button></li>`;
  $("c").focus();
  show(false);
  $("c").remove();
  await Promise.resolve();
  expect(document.activeElement).toBe($("a"));
});

it("stays in an open sheet, and leaves one that closes to say itself where the focus goes", async () => {
  const sheet = `<div id="sheet" role="dialog" tabindex="-1"><button id="ok">OK</button><button id="x">x</button></div>`;
  document.body.insertAdjacentHTML("beforeend", `<div>${sheet}</div>`);
  expect(await without("x")).toBe("sheet");
  expect(await without("ok", $("sheet"))).toBe("body");
});

it("takes no focus that you moved or let go of", async () => {
  $("b").focus();
  $("a").focus();
  $("b").remove();
  await Promise.resolve();
  expect(document.activeElement).toBe($("a"));
  // A click on nothing.
  $("a").blur();
  await Promise.resolve();
  $("a").remove();
  await Promise.resolve();
  expect(document.activeElement).toBe(document.body);
});

it("leaves it be when a field closes because you left it", async () => {
  $("two").innerHTML = `<input id="field">`;
  $("field").addEventListener("focusout", () => queueMicrotask(() => $("field").remove()));
  $("field").focus();
  $("field").blur();
  await Promise.resolve();
  await Promise.resolve();
  expect(document.getElementById("field")).toBeNull();
  expect(document.activeElement).toBe(document.body);
});

it("knows what had the focus before it started", async () => {
  $("a").remove();
  await Promise.resolve();
  expect(document.activeElement).toBe(document.querySelector("main"));
});

it("focuses the row's main button when a multi-session workspace row carries aria-current", async () => {
  document.body.innerHTML = `
    <div>
      <nav class="kd-sidebar" tabindex="-1">
        <div class="kd-workspace-row" aria-current="true">
          <span class="kd-workspace-map"><button id="cell" type="button" tabindex="-1">Pane 1</button></span>
          <button id="ws-main" type="button" class="kd-workspace-main">Group · 2</button>
        </div>
        <button id="other" type="button">Other</button>
      </nav>
      <main tabindex="-1"><button id="in-main" type="button">In main</button></main>
    </div>`;
  const sidebar = document.querySelector<HTMLElement>(".kd-sidebar");
  if (!sidebar) throw new Error("Missing sidebar");
  $("in-main").focus();
  focusIn(sidebar);
  expect(document.activeElement).toBe($("ws-main"));
  expect(await without("other")).toBe("ws-main");
});
