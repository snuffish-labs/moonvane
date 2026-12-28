// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";
import { findQuote, selectedQuote } from "../../../src/renderer/chat/quoting.js";

const TURNS = `
  <div data-turn="u1">
    <h3 class="kd-sr-only">Claude</h3>
    <p>It rounds <strong>once</strong>
      <em>now</em>.</p>
    <ul>
      <li>Stripe is untouched.</li>
      <li>Stripe is untouched.</li>
    </ul>
    <div><button>Copy</button><pre><code>a = 1
  b = 2</code></pre></div>
    <table><tbody><tr><td>Net</td><td>100</td></tr><tr><td>VAT</td><td>25</td></tr></tbody></table>
  </div>
  <div data-turn="u2"><p>Stripe is untouched.</p></div>
  <div id="tail"><p>Not said by anyone.</p></div>`;
let log: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = `<div id="log">${TURNS}</div>`;
  log = document.querySelector<HTMLElement>("#log") as HTMLElement;
});

const find = (selector: string, n = 0) => log.querySelectorAll(selector)[n] as Element;
function select(from: Node, to: Node, start = 0, end = to.childNodes.length) {
  document.getSelection()?.setBaseAndExtent(from, start, to, end);
  return selectedQuote(log);
}

describe("what you select in the conversation", () => {
  it("reads as it is drawn: a line per block and code as it stands, without buttons or hidden words", () => {
    const quote = select(find("h3"), find("table"))?.quote;
    expect(quote).toBe(
      "It rounds once now.\nStripe is untouched.\nStripe is untouched.\na = 1\n  b = 2\nNet 100\nVAT 25",
    );
  });

  it("keeps the file links in it, and leaves out a code block's head", () => {
    log.innerHTML = `<div data-turn="u1"><p>See <button class="kd-file-link">pay.ts:42</button>.</p>
      <header class="kd-code-head"><span>ts</span></header><pre>a</pre></div>`;
    expect(select(find("p"), find("pre"))?.quote).toBe("See pay.ts:42.\na");
  });

  it("keeps the rows of a report to the coordinator apart", () => {
    log.innerHTML = `<div data-turn="u1"><dl><dt>Done</dt><dd>The export.</dd><dt>Left</dt><dd>Nothing.</dd></dl></div>`;
    expect(select(find("dt"), find("dd", 1))?.quote).toBe("Done\nThe export.\nLeft\nNothing.");
  });

  it("is only the part you selected", () => {
    const text = find("li").firstChild as Text;
    expect(select(text, text, 7, 9)?.quote).toBe("is");
  });

  it("is nothing outside the turns", () => {
    expect(select(find("#tail p"), find("#tail p"))).toBeNull();
    expect(select(find("#log p") ?? log, log, 0, 0)).toBeNull();
  });
});

describe("where a quote stands", () => {
  it("is found again after the log has drawn anew, the same one of several", () => {
    const selected = select(find("li", 1), find("li", 1));
    expect(selected?.place).toEqual({ turn: "u1", nth: 1, aside: false });
    log.innerHTML = `<div data-turn="u0"><p>Stripe is untouched.</p></div>${TURNS}`;
    const range = selected && findQuote(log, selected.quote, selected.place);
    expect(range?.toString()).toBe("Stripe is untouched.");
    expect(range?.startContainer.parentElement).toBe(find("li", 1));
  });

  it("is the same once what the turn did opens over it with the same words", () => {
    const place = select(find("li"), find("li"))?.place ?? { nth: -1 };
    find("h3").insertAdjacentHTML("afterend", '<ol class="kd-steps"><li>Stripe is untouched.</li></ol>');
    const range = findQuote(log, "Stripe is untouched.", place);
    expect(range?.startContainer.parentElement?.closest("ul")).toBe(find("ul"));
    expect(select(find("ol li"), find("ol li"))?.place).toEqual({ turn: "u1", nth: 0, aside: true });
  });

  it("runs over blocks and markup", () => {
    const range = findQuote(log, "once now.\nStripe", { turn: "u1", nth: 0 });
    expect(range?.startContainer.parentElement?.tagName).toBe("STRONG");
    expect(range?.endContainer.parentElement).toBe(find("li"));
  });

  it("is nowhere while its turn is folded or its words are gone", () => {
    expect(findQuote(log, "Stripe is untouched.", { turn: "u9", nth: 0 })).toBeNull();
    expect(findQuote(log, "Something else", { turn: "u1", nth: 0 })).toBeNull();
  });
});
