// Calculator on a Mac while Claude uses it in an example session: its window as the helper would picture it.

import type { OtherAppShown } from "../../shared/other-app.js";

const KEYS = ["AC", "±", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "⌫", "="];
/** Where its % is. */
const PERCENT = { x: 169, y: 147, width: 69, height: 56 };
const drawnKey = (name: string, i: number) => {
  const [x, y] = [13 + (i % 4) * 78, 147 + Math.floor(i / 4) * 64];
  const fill = i % 4 === 3 ? "#f29a2e" : i < 3 ? "#5b5b60" : "#444448";
  return `<rect x="${x}" y="${y}" width="69" height="56" rx="28" fill="${fill}"/><text x="${x + 34.5}" y="${y + 36}" font-size="22" text-anchor="middle">${name}</text>`;
};
const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="330" height="471" fill="#fff" font-family="system-ui">
<rect width="330" height="471" rx="11" fill="#2b2b2e"/><circle cx="19" cy="22" r="6" fill="#ff5f57"/><circle cx="39" cy="22" r="6" fill="#febc2e"/>
<circle cx="59" cy="22" r="6" fill="#28c840"/><text x="165" y="27" font-size="13" text-anchor="middle" fill="#bbb">Calculator</text>
<text x="316" y="71" font-size="19" text-anchor="end" fill="#aaa">200 + 10%</text><text x="316" y="124" font-size="48" text-anchor="end">20</text>
${KEYS.map(drawnKey).join("")}</svg>`;

/** Claude clicks its %. */
export const calculator: OtherAppShown = {
  app: { id: "com.apple.calculator", name: "Calculator" },
  picture: `data:image/svg+xml,${encodeURIComponent(picture)}`,
  act: "clicks %",
  at: { x: PERCENT.x / 330, y: PERCENT.y / 471, width: PERCENT.width / 330, height: PERCENT.height / 471 },
  using: true,
};

/** The same on Linux, which gives no picture: its window in words. */
export const calculatorInWords: OtherAppShown = {
  app: { id: "org.gnome.Calculator", name: "Calculator" },
  picture: null,
  live: null,
  read: {
    title: "Calculator",
    parts: [
      { role: "label", name: "200 + 10%", enabled: true },
      { role: "text box", name: "", value: "20", enabled: true },
      ...KEYS.map((name) => ({ role: "button", name, enabled: true })),
      { role: "switch", name: "Scientific", value: "off", enabled: true },
      ...["File", "Edit", "View", "Help"].map((name) => ({ role: "menu item", name, enabled: true })),
    ],
    cut: false,
  },
  act: "clicks %",
  at: null,
  on: 4,
  using: true,
};

/** The same when you share its window: a Linux desktop's picture is as large as the screen, with the window's shadow in it. */
export const calculatorShared: OtherAppShown = {
  ...calculatorInWords,
  live: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900">
<rect x="50" y="50" width="350" height="491" rx="20" opacity="0.2"/><g transform="translate(60 60)">${picture}</g></svg>`)}`,
};
