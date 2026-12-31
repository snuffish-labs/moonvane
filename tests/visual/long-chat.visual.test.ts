import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { builtPages } from "./diff-page.js";

/**
 * A long conversation leaves Claude's texts far from the view out of the page's layout (#2566), each with the height it
 * had, so the log scrolls as if all of them were laid out.
 */
const openWindow = builtPages(4216);

const now = Date.now();
const words = (n: number) =>
  `Answer ${n}. ${"The refund goes back to the card it came from. ".repeat(2 + ((n * 7) % 9))}`;
const parts = Array.from({ length: 80 }, (_, n) => ({
  type: "text" as const,
  content: `${words(n)}\n\n\`\`\`ts\nexport const refund${n} = ${n};\n\`\`\``,
}));
const messages = [
  { id: "u1", role: "user" as const, parts: [{ type: "text" as const, content: "Go through the refunds" }] },
  { id: "a1", role: "assistant" as const, parts },
];
const data: BridgeData = {
  past: [],
  sessions: [{ id: "1", title: "Refunds", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
  said: { "1": [{ ...cartHello(now, false), messages, subagents: [] }] },
};

/** The same with a short session before it, which the window opens at first: the long one isn't drawn until you go to it. */
const second: BridgeData = {
  ...data,
  sessions: [
    { id: "0", title: "Receipts", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
    ...data.sessions,
  ],
  said: { ...data.said, "0": [cartHello(now, false)] },
};

/** The log in sight: a session you left keeps its own, hidden. */
const log = (page: Page) => page.locator(".kd-chat:visible").first();
const far = (page: Page) => page.locator(".kd-reply[data-far]").count();
/** The first of Claude's texts under the log's top, and how far down it stands. */
const read = (page: Page) =>
  log(page).evaluate((el) => {
    const { top } = el.getBoundingClientRect();
    const at = [...el.querySelectorAll(".kd-reply")].find((r) => r.getBoundingClientRect().bottom > top + 1);
    return { text: at?.textContent?.slice(0, 10), down: Math.round((at?.getBoundingClientRect().top ?? 0) - top) };
  });
/** How far the log's height is from what it is with every text laid out. */
const offBy = (page: Page) =>
  log(page).evaluate((el) => {
    const marked = [...el.querySelectorAll<HTMLElement>(".kd-reply[data-far]")];
    const height = el.scrollHeight;
    for (const reply of marked) delete reply.dataset.far;
    const whole = el.scrollHeight;
    for (const reply of marked) reply.dataset.far = "";
    return Math.abs(height - whole);
  });

async function openLong(): Promise<Page> {
  const page = await openWindow("mocha", "mac", data);
  await page.keyboard.press("Meta+1");
  await page.getByText("Answer 79.").waitFor();
  await expect.poll(() => far(page)).toBeGreaterThan(40);
  // They are left out at a guess of their height first, and measured once the page has nothing to do.
  await expect.poll(() => offBy(page)).toBeLessThanOrEqual(1);
  return page;
}

describe("a long conversation", () => {
  it("lays out only the texts at its end to show the first time, and stays there as the others are measured", async () => {
    const page = await openWindow("mocha", "mac", second);
    // Nothing is measured until the test says so. The page must hear it before it draws the texts, so they aren't in the
    // session it opens at first.
    await page.evaluate("window.requestIdleCallback = (then) => { window.idle = then; return 1; }");
    await page.keyboard.press("Meta+2");
    await page.getByText("Answer 79.").waitFor();
    // Those left out as it was drawn: what goes far later has its height already.
    expect(await far(page)).toBeGreaterThan(40);
    expect(await offBy(page)).toBeGreaterThan(1);
    const left = () => log(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    expect(await left()).toBe(0);
    // The page asks once the browser has told it the texts' sizes, which can be after they show.
    await page.waitForFunction("window.idle !== undefined");
    for (let i = 0; i < 10; i++) await page.evaluate("window.idle()");
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    expect(await left()).toBe(0);
    await page.close();
  });

  it("leaves out the texts far from the view, and is as tall as with all of them", async () => {
    const page = await openLong();
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    await log(page).evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(() => page.locator(".kd-reply:not([data-far])").first().textContent()).toContain("Answer 0.");
    expect(await far(page)).toBeGreaterThan(40);
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    await page.close();
  });

  it("measures them all before a scroll you begin meanwhile, which then goes as far as it would", async () => {
    const page = await openWindow("mocha", "mac", second);
    await page.evaluate("window.requestIdleCallback = () => 1");
    await page.keyboard.press("Meta+2");
    await page.getByText("Answer 79.").waitFor();
    expect(await offBy(page)).toBeGreaterThan(1);
    await log(page).hover();
    await page.mouse.wheel(0, -300);
    const left = () => log(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    await expect.poll(left).toBe(300);
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    await page.close();
  });

  it("closes a turn with only what showed of it, from where that stood", async () => {
    const page = await openLong();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
    const last = (at: string) =>
      page
        .locator(`${at} .kd-reply`)
        .last()
        .evaluate((el) => el.getBoundingClientRect().top);
    const stood = await last(".kd-chat");
    const box = page.getByRole("textbox", { name: "Message Claude" });
    await box.fill("Now the receipts");
    await box.press("Enter");
    const leaving = ".kd-chat[data-leaving] > .kd-turn";
    await page.locator(leaving).waitFor();
    // A pixel is what the log's end is rounded to.
    expect(Math.abs((await last(leaving)) - stood)).toBeLessThanOrEqual(1);
    expect(await page.locator(`${leaving} .kd-reply`).count()).toBeLessThan(15);
    await page.close();
  });

  it("keeps what you read at its place when the window gets another width", async () => {
    const page = await openLong();
    await log(page).evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
    await expect.poll(async () => (await read(page)).text).toMatch(/^Answer [34]/);
    await page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
    const before = await read(page);
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(async () => (await read(page)).text).toBe(before.text);
    await expect.poll(() => far(page)).toBeGreaterThan(40);
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    expect((await read(page)).text).toBe(before.text);
    await page.close();
  });

  it.each([
    { by: "a little", times: 12, share: 0.3 },
    { by: "a whole screen", times: 6, share: 1 },
  ])(
    "keeps what you read at its place when a text above it comes near at another height, $by at a time",
    async (go) => {
      const page = await openLong();
      await page.addStyleTag({ content: ".kd-reply .kd-code-block { margin-top: 40px; }" });
      const moved = await log(page).evaluate(async (el, { times, share }) => {
        const step = Math.round(el.clientHeight * share);
        const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const off: number[] = [];
        for (let i = 0; i < times; i++) {
          const { top } = el.getBoundingClientRect();
          const at = [...el.querySelectorAll(".kd-reply")].find((r) => r.getBoundingClientRect().bottom > top + 1);
          const down = at?.getBoundingClientRect().top ?? 0;
          el.scrollBy(0, -step);
          await frames();
          off.push(Math.round((at?.getBoundingClientRect().top ?? 0) - down - step));
        }
        return off;
      }, go);
      expect(moved).toEqual(moved.map(() => 0));
      await page.close();
    },
  );

  it("grows with what Claude writes while you read further up", async () => {
    const page = await openLong();
    await log(page).evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(() => page.locator(".kd-reply").last().getAttribute("data-far")).toBe("");
    const height = () => log(page).evaluate((el) => el.scrollHeight);
    const before = await height();
    const longer = parts.map((p, n) => (n === 79 ? { ...p, content: `${p.content}\n\n${words(5).repeat(9)}` } : p));
    const chunk = { type: "MESSAGES_SNAPSHOT", messages: [messages[0], { ...messages[1], parts: longer }] };
    await page.evaluate(`window.say(${JSON.stringify({ type: "agui", chunk })})`);
    await expect.poll(height).toBeGreaterThan(before + 200);
    await expect.poll(() => page.locator(".kd-reply").last().getAttribute("data-far")).toBe("");
    expect(await offBy(page)).toBeLessThanOrEqual(1);
    expect(await log(page).evaluate((el) => el.scrollTop)).toBe(0);
    await page.close();
  });

  it("stays at its end when the window gets another width", async () => {
    const page = await openLong();
    await page.setViewportSize({ width: 1000, height: 900 });
    const left = () => log(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    await expect.poll(left).toBe(0);
    await expect.poll(() => far(page)).toBeGreaterThan(40);
    expect(await left()).toBe(0);
    await page.close();
  });
});
