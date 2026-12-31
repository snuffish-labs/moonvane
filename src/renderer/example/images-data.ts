// Sessions whose answers name images: a screenshot of Calculator, and the start page of a shop at two widths. Each image
// is as main would read it.

import type { UIMessage } from "@tanstack/ai";
import type { NamedImage } from "../../shared/ipc.js";
import { asked, hello, read, run, said } from "./cart.js";

const MIN = 60_000;

const svg = (width: number, height: number, drawn: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="system-ui" fill="#222">${drawn}</svg>`)}`;

const KEYS = "⌫ ( ) mod π 7 8 9 ÷ √ 4 5 6 × x² 1 2 3 − = 0 . % +".split(" ");
const key = (name: string, i: number) => {
  const [x, y] = [12 + (i % 5) * 68, 188 + Math.floor(i / 5) * 52];
  const fill = name === "=" ? "#3584e4" : /[\d.]/.test(name) ? "#e6e6e8" : "#d6d6da";
  return `<rect x="${x}" y="${y}" width="62" height="46" rx="8" fill="${fill}"/><text x="${x + 31}" y="${y + 29}" font-size="18" text-anchor="middle"${name === "=" ? ' fill="#fff"' : ""}>${name}</text>`;
};
const calculator = svg(
  360,
  452,
  `<rect width="360" height="452" fill="#fafafb"/><rect width="360" height="46" fill="#ebebed"/><rect y="46" width="360" height="130" fill="#fff"/>
<text x="14" y="28" font-size="15">Undo</text><text x="180" y="28" font-size="15" font-weight="700" text-anchor="middle">Basic</text><text x="346" y="28" font-size="15" text-anchor="end">✕</text>
<text x="14" y="75" font-size="15" fill="#666">25+10×25</text><text x="346" y="75" font-size="15" text-anchor="end" fill="#666">= 275</text><text x="346" y="144" font-size="30" text-anchor="end">275</text>${KEYS.map(key).join("")}`,
);

const GOODS = ["Lamp", "Chair", "Clock", "Vase", "Table", "Rug", "Mirror", "Shelf"];
/** The start page, `width` wide with its goods in so many columns. */
function startPage(width: number, columns: number): string {
  const wide = (width - 48 - 16 * (columns - 1)) / columns;
  const height = 116 + 232 * Math.ceil(GOODS.length / columns);
  const goods = GOODS.map((name, i) => {
    const [x, y] = [24 + (i % columns) * (wide + 16), 110 + Math.floor(i / columns) * 232];
    return `<rect x="${x}" y="${y}" width="${wide}" height="140" rx="8" fill="hsl(${i * 45} 45% 75%)"/><text x="${x + 12}" y="${y + 168}" font-weight="700">${name}</text><text x="${x + 12}" y="${y + 190}">${20 + i * 13} €</text>`;
  });
  return svg(
    width,
    height,
    `<rect width="${width}" height="${height}" fill="#fff"/><rect width="${width}" height="52" fill="#1d3557"/><text x="24" y="32" font-weight="700" fill="#fff">Northwind Shop</text><text x="24" y="92" font-size="28" font-weight="700">New this week</text>${goods.join("")}`,
  );
}

const CALCULATOR = "/tmp/shots/calculator-result.png";
const WIDE = "/tmp/shop/wide.png";
const PHONE = "/tmp/shop/phone.png";
const BEFORE = "/tmp/shop/before.png";

/** The images these sessions name, but for the one from before, which is gone. */
export const namedImages = (now: number): Record<string, NamedImage> =>
  Object.fromEntries(
    Object.entries({ [CALCULATOR]: calculator, [WIDE]: startPage(1280, 4), [PHONE]: startPage(390, 1) }).map(
      ([file, src]) => [file, { file, src, changedAt: now - 10 * MIN }],
    ),
  );

const sum = (now: number): UIMessage[] => [
  asked("u1", "Use the desktop calculator and do 25 × 5.", now - 30 * MIN, 1),
  { id: "a1", role: "assistant", parts: [...run('gnome-calculator --solve "25*5"', "125"), said("25 × 5 = 125")] },
];

/** Claude names one screenshot, in a code block. */
export const imageHello = (now: number) =>
  hello(
    [
      ...sum(now),
      asked("u2", "Do 25+10*25 in the calculator too, and give me a printscreen of it.", now - 5 * MIN, 2),
      {
        id: "a2",
        role: "assistant",
        parts: [
          ...run('gnome-calculator --equation "25+10*25"'),
          ...run(`import -window 52428804 ${CALCULATOR}`),
          ...read(CALCULATOR),
          said(
            `25 + 10 × 25 = **275**. The calculator is open on your screen, and the screenshot shows \`25+10*25 = 275\`:\n\n\`\`\`\n${CALCULATOR}\n\`\`\`\n\nIt shows only the calculator window, not the rest of your screen.`,
          ),
        ],
      },
    ],
    false,
  );

/** Claude names three in a list, and the last is gone. */
export const imagesHello = (now: number) =>
  hello(
    [
      ...sum(now),
      asked(
        "u2",
        "Give me printscreens of the start page, wide and on a phone, and the one from before.",
        now - 5 * MIN,
        2,
      ),
      {
        id: "a2",
        role: "assistant",
        parts: [
          ...run(`npx playwright screenshot --full-page http://localhost:5173 ${WIDE}`),
          said(
            `Here is the start page at both widths, and as it was before the change:\n\n- Wide: \`${WIDE}\`\n- Phone: \`${PHONE}\`\n- Before: \`${BEFORE}\`\n\nUnder 600 px the cards go to one column.`,
          ),
        ],
      },
    ],
    false,
  );
