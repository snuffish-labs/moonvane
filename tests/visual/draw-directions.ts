import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "playwright-core";

/** One of the three directions. `draw` runs in the page, so it names nothing outside itself. */
interface Direction {
  name: string;
  good: string;
  cost: string;
  recommended?: boolean;
  draw: () => void;
}

/** What the file given to `npm run draw` exports as its default. */
interface Directions {
  question: string;
  /** What the three are called, when it isn't ABC: a mix of A, B and C goes on with DEF. */
  letters?: string;
  /** The part of the window to show, when the whole of it is too much. */
  clip?: { x: number; y: number; width: number; height: number };
  directions: Direction[];
}

const isText = (value: unknown) => typeof value === "string" && value.trim() !== "";

async function readDirections(file: string): Promise<Directions> {
  const asked = ((await import(pathToFileURL(file).href)) as { default?: Directions }).default;
  if (!asked || !isText(asked.question)) throw new Error(`${file} exports no question as its default`);
  if (asked.directions?.length !== 3) throw new Error(`${file} needs three directions`);
  for (const [i, d] of asked.directions.entries()) {
    if (![d.name, d.good, d.cost].every(isText) || typeof d.draw !== "function") {
      throw new Error(`Direction ${i + 1} in ${file} needs a name, good, cost and draw`);
    }
  }
  if (asked.letters !== undefined && !/^[A-Z]{3}$/.test(asked.letters)) {
    throw new Error(`${file} needs three capital letters in letters`);
  }
  if (asked.directions.filter((d) => d.recommended).length !== 1) {
    throw new Error(`${file} needs one direction marked recommended`);
  }
  return asked;
}

/** Changes the page with `draw`, and returns what takes the changes back. */
async function drawOn(page: Page, draw: () => void): Promise<() => Promise<void>> {
  const watching = await page.evaluateHandle(() => {
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((seen) => records.push(...seen));
    const all = { subtree: true, childList: true, attributes: true, characterData: true };
    observer.observe(document, { ...all, attributeOldValue: true, characterDataOldValue: true });
    // What a mutation record doesn't tell: where things are scrolled to, and what is in the fields.
    const scrolled = [...document.querySelectorAll("*")].map((e) => [e, e.scrollTop, e.scrollLeft] as const);
    const fields = [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")].map(
      (field) => [field, field.value, field.checked] as const,
    );
    return { records, observer, scrolled, fields };
  });
  await page.evaluate(draw);
  await watching.evaluate(({ records, observer }) => {
    records.push(...observer.takeRecords());
    observer.disconnect();
  });
  return async () => {
    await watching.evaluate(({ records }) => {
      const attribute = (element: Element, name: string, was: string | null) =>
        was === null ? element.removeAttribute(name) : element.setAttribute(name, was);
      const children = ({ target, addedNodes, removedNodes, nextSibling }: MutationRecord) => {
        for (const node of addedNodes) target.removeChild(node);
        for (const node of removedNodes) target.insertBefore(node, nextSibling);
      };
      for (const r of records.reverse()) {
        if (r.type === "childList") children(r);
        else if (r.type === "characterData") r.target.nodeValue = r.oldValue;
        else attribute(r.target as Element, r.attributeName ?? "", r.oldValue);
      }
    });
    await watching.evaluate(({ scrolled, fields }) => {
      for (const [field, value, checked] of fields) {
        // Writing the same value again would lose the selection in it.
        if (field.value !== value) field.value = value;
        if (field.checked !== checked) field.checked = checked;
      }
      for (const [element, top, left] of scrolled) element.scrollTo({ top, left, behavior: "instant" });
    });
  };
}

/**
 * Draws three directions on a view that is open in the built app, so that sizes, type and spacing are the app's own.
 * Each is taken back before the next, so all three start from the view as it is today. A copy of the page would be
 * simpler to throw away, but it has no selection, open menu or find marks. Writes the view as it is today, each
 * direction, and a sheet with all four.
 */
export async function drawDirections(page: Page, file: string, out: string): Promise<void> {
  const { question, letters = "ABC", clip, directions } = await readDirections(file);
  mkdirSync(out, { recursive: true });
  const shoot = (name: string) => page.screenshot({ path: resolve(out, `${name}.png`), ...(clip ? { clip } : {}) });
  const shots = [{ title: "Today", lines: [] as string[], png: await shoot("today") }];
  for (const [i, direction] of directions.entries()) {
    const letter = letters.charAt(i);
    const takeBack = await drawOn(page, direction.draw);
    shots.push({
      title: `${letter}. ${direction.name}${direction.recommended ? " (recommended)" : ""}`,
      lines: [`Good: ${direction.good}`, `Cost: ${direction.cost}`],
      png: await shoot(letter),
    });
    await takeBack();
  }
  await writeSheet(page, question, shots, resolve(out, "sheet.png"));
}

async function writeSheet(
  page: Page,
  question: string,
  shots: { title: string; lines: string[]; png: Buffer }[],
  path: string,
) {
  const sheet = await page.context().browser()?.newPage();
  if (!sheet) throw new Error("The page has no browser to draw the sheet in");
  await sheet.setContent(`<style>
    body { margin: 0; padding: 24px; width: max-content; background: #333; color: #fff; font: 18px/1.4 system-ui }
    h1 { margin: 0 0 24px; font-size: 32px } h2 { margin: 0; font-size: 24px } p { margin: 0 }
    main { display: grid; grid-template-columns: auto auto; gap: 32px 24px } section { display: grid; align-content: end }
    img { margin-top: 12px }
  </style><h1></h1><main></main>`);
  await sheet.evaluate(
    async ({ question, shots }) => {
      const add = (parent: Element, tag: string, text: string) => {
        const element = document.createElement(tag);
        element.textContent = text;
        parent.append(element);
      };
      document.querySelector("h1")?.append(question);
      for (const { title, lines, png } of shots) {
        const section = document.createElement("section");
        add(section, "h2", title);
        for (const line of lines) add(section, "p", line);
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        // A long line wraps at the picture's width rather than widening its column.
        section.style.width = `${image.width}px`;
        section.append(image);
        document.querySelector("main")?.append(section);
      }
    },
    { question, shots: shots.map((s) => ({ ...s, png: s.png.toString("base64") })) },
  );
  await sheet.locator("body").screenshot({ path });
  await sheet.close();
}
