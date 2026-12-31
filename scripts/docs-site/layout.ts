// The site's two kinds of page, as the boards DS-home and DS-guide draw them.

import { posix } from "node:path";
import { CRESCENT_PATH, PIVOT, VANE_PATH } from "../../src/ui/spark-geometry.ts";
import type { Page } from "./markdown.ts";
import { GROUPS, STARTERS } from "./pages.ts";

const REPOSITORY = "https://github.com/snuffish-labs/moonvane";

const html = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? "&quot;");

const icon = (path: string, size = 16) =>
  `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
const SEARCH = "M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9M10.3 10.3L14 14";
const MOON = "M13 9.6A5.6 5.6 0 0 1 6.4 3A5.6 5.6 0 1 0 13 9.6Z";
const MENU = "M2 4h12M2 8h12M2 12h12";
const OUT = "M6 3h7v7M13 3L4 12";

const VANE = `<path class="star" d="${CRESCENT_PATH}"/><path class="moon" d="${VANE_PATH}"/><circle class="star" cx="${PIVOT.cx}" cy="${PIVOT.cy}" r="${PIVOT.r}"/>`;

/** The night sky: a line of stars, and the Crescent Vane in its compass. */
function sky(stars: boolean): string {
  const ticks = Array.from({ length: 24 }, (_, i) => i * 15)
    .map((turn) => `<path d="M548 13V${turn % 90 === 0 ? 1 : 8}" transform="rotate(${turn} 548 138)"/>`)
    .join("");
  const points = [
    [48, 104, 3],
    [104, 52, 3.5],
    [164, 92, 3],
    [224, 44, 4],
    [290, 112, 3.5],
    [352, 72, 5],
  ] as const;
  const line = stars
    ? `<path class="line" d="M${points.map(([x, y]) => `${x} ${y}`).join("L")}"/>${points.map(([x, y, r]) => `<circle class="point" cx="${x}" cy="${y}" r="${r}"/>`).join("")}`
    : "";
  return `<svg class="sky" viewBox="0 0 700 280" aria-hidden="true"><circle class="halo" cx="548" cy="138" r="125"/><g class="ticks">${ticks}</g><g transform="translate(422.5 13) scale(2.5)">${VANE}</g>${line}</svg>`;
}

const HILLS = `<svg class="hills" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40C150 0 250 0 420 40S750 60 900 20S1120 30 1200 40V120H0Z"/><path d="M0 80C180 40 300 100 520 70S900 50 1200 85V120H0Z"/><path d="M0 108C300 90 500 116 760 104S1100 100 1200 108V120H0Z"/></svg>`;

const searchBox = (className: string) => `<div class="search ${className}">
<label>${icon(SEARCH)}<input type="search" placeholder="Search the docs" aria-label="Search the docs" role="combobox" aria-expanded="false" aria-controls="results" aria-autocomplete="list" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>
<div class="results" id="results" role="listbox" aria-label="Results" hidden></div>
</div>`;

interface Site {
  pages: ReadonlyMap<string, Page>;
}

const titleOf = (site: Site, path: string) => site.pages.get(path)?.title ?? path;

function list(site: Site, root: string, current?: Page): string {
  const groups = GROUPS.map(({ name, pages }) => {
    const links = pages.map((path) => {
      const here = path === current?.path;
      const link = `<a href="${root}${path}.html"${here ? ' aria-current="page"' : ""}>${html(titleOf(site, path))}</a>`;
      if (!here || current.sections.length === 0) return link;
      return `${link}<div class="sub">${current.sections.map((s) => `<a href="#${s.id}">${html(s.heading)}</a>`).join("")}</div>`;
    });
    return `<h2>${name}</h2>${links.join("")}`;
  });
  return `<nav class="list" id="list" aria-label="Pages">${groups.join("")}</nav>`;
}

interface Shell {
  title: string;
  description: string;
  root: string;
  kind: "home" | "guide";
  main: string;
  current?: Page;
}

function shell(site: Site, { title, description, root, kind, main, current }: Shell): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(title)}</title>
<meta name="description" content="${html(description)}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${root}assets/icon.svg">
<link rel="stylesheet" href="${root}assets/site.css">
<script>try{const t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch{}</script>
<script type="module" src="${root}assets/client.js"></script>
</head>
<body class="${kind}" data-root="${root}">
<a class="skip" href="#main">Skip to the page</a>
<header class="bar">
<a class="brand" href="${root}index.html"><svg width="24" height="24" viewBox="8 8 84 84" aria-hidden="true">${VANE}</svg>MoonVane <span>docs</span></a>
${kind === "guide" ? searchBox("top") : ""}
<div class="end">
<a class="out" href="${REPOSITORY}">GitHub ${icon(OUT, 14)}</a>
<button type="button" class="theme" aria-label="Switch between light and dark">${icon(MOON)}</button>
<button type="button" class="find" aria-label="Search">${icon(SEARCH, 18)}</button>
<button type="button" class="menu" aria-label="All pages" aria-expanded="false" aria-controls="list">${icon(MENU, 18)}</button>
</div>
</header>
<div class="body">
${list(site, root, current)}
<main id="main" tabindex="-1">${main}</main>
</div>
</body>
</html>
`;
}

export function homePage(site: Site): string {
  const cards = STARTERS.map(
    ({ page, says }) => `<a href="${page}.html"><b>${html(titleOf(site, page))}</b>${html(says)}</a>`,
  );
  const tiles = GROUPS.flatMap(({ name, pages, tile }) => {
    if (!tile) return [];
    const first = pages[0] ?? "";
    const picture = (mode: "dark" | "light") =>
      `<img class="${mode}" src="guide/images/${tile.picture}${mode === "light" ? "-latte" : ""}.png" alt="" loading="lazy" style="width:${tile.width}px;left:${tile.x}px;top:${tile.y}px">`;
    const links = pages.map((path) => `<a href="${path}.html">${html(titleOf(site, path))}</a>`);
    const more = links.slice(3);
    return [
      `<section class="tile"><a class="picture" href="${first}.html" tabindex="-1" aria-hidden="true">${picture("dark")}${picture("light")}</a><h2>${name}</h2>${links.slice(0, 3).join("")}${more.length > 0 ? `<details><summary>${more.length} more</summary>${more.join("")}</details>` : ""}</section>`,
    ];
  });
  return shell(site, {
    title: "MoonVane docs",
    description:
      "Run many Claude Code sessions at once, and answer everything that waits on you in one place. The guide to MoonVane.",
    root: "",
    kind: "home",
    main: `<div class="night">${HILLS}<div class="ask">${sky(true)}<h1>What do you want to do?</h1>${searchBox("big")}<div class="cards">${cards.join("")}</div></div><div class="tiles">${tiles.join("")}</div></div>`,
  });
}

export function guidePage(site: Site, page: Page): string {
  const order = GROUPS.flatMap((group) => group.pages);
  const at = order.indexOf(page.path);
  const root = `${posix.relative(posix.dirname(page.path), "")}/`;
  const beside = (path: string | undefined, says: string) =>
    path === undefined
      ? "<span></span>"
      : `<a href="${root}${path}.html"><small>${says}</small>${html(titleOf(site, path))}</a>`;
  const group = GROUPS.find(({ pages }) => pages.includes(page.path))?.name ?? "";
  return shell(site, {
    title: `${page.title} · MoonVane docs`,
    description: (page.found[0]?.text ?? "").slice(0, 160),
    root,
    kind: "guide",
    current: page,
    main: `<div class="band">${sky(false)}${HILLS}<p>${group}</p><h1>${html(page.title)}</h1></div>
<article class="prose">
${page.html}
<nav class="beside" aria-label="More pages">${beside(order[at - 1], "Before")}${beside(order[at + 1], "Next")}</nav>
</article>`,
  });
}
