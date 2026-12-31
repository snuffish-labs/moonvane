// What the docs site does in the browser: search, the light and dark switch, the phone's list, and the diagrams.
// The build strips its types and serves it as it is, so it imports nothing.

/** One section of a page: its page's title, its heading, where it is, and its text. */
export type Entry = readonly [title: string, heading: string, url: string, text: string];

/** The sections that have every word of `query`, those that have them in the title or heading first. */
export function search(entries: readonly Entry[], query: string, limit = 8): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const score = ([title, heading, , text]: Entry) => {
    let total = 0;
    for (const word of words) {
      const at = [heading, title, text].findIndex((part) => part.toLowerCase().includes(word));
      if (at === -1) return 0;
      total += [8, 4, 1][at] ?? 0;
    }
    // A page's own first part goes before its sections when only the title has the words.
    return heading === "" ? total + 1 : total;
  };
  return entries
    .map((entry) => ({ entry, points: score(entry) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

/** The words around the first match, cut at spaces. */
export function excerpt(text: string, query: string, length = 140): string {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  const first = words.map((word) => lower.indexOf(word)).filter((at) => at >= 0);
  const from = first.length === 0 ? 0 : Math.max(0, Math.min(...first) - 40);
  const start = from === 0 ? 0 : text.indexOf(" ", from) + 1;
  if (start + length >= text.length) return (start > 0 ? "… " : "") + text.slice(start);
  const end = text.lastIndexOf(" ", start + length);
  return `${start > 0 ? "… " : ""}${text.slice(start, end > start ? end : start + length)} …`;
}

function marked(text: string, query: string): Node[] {
  const words = query.split(/\s+/).filter(Boolean);
  const any = new RegExp(`(${words.map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")).join("|")})`, "giu");
  return text.split(any).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const mark = document.createElement("mark");
    mark.textContent = part;
    return mark;
  });
}

function startSearch(box: HTMLElement, root: string): void {
  const input = box.querySelector("input");
  const results = box.querySelector<HTMLElement>(".results");
  if (!input || !results) return;
  let entries: Promise<Entry[]> | undefined;
  let at = 0;

  const say = (text: string) => {
    const line = document.createElement("p");
    line.textContent = text;
    results.replaceChildren(line);
  };
  const open = (on: boolean) => {
    results.hidden = !on;
    input.setAttribute("aria-expanded", String(on));
    if (on) return;
    // Nothing stays for Enter to open while the list is away.
    results.replaceChildren();
    input.removeAttribute("aria-activedescendant");
  };
  const pick = (to: number) => {
    const rows = results.querySelectorAll("a");
    if (rows.length === 0) return;
    at = (to + rows.length) % rows.length;
    rows.forEach((row, i) => {
      row.setAttribute("aria-selected", String(i === at));
      if (i === at) row.scrollIntoView({ block: "nearest" });
    });
    input.setAttribute("aria-activedescendant", `result-${at}`);
  };
  const load = () => {
    entries ??= fetch(`${root}assets/search.json`).then((answer) => {
      if (!answer.ok) throw new Error(`The search list answered ${answer.status}`);
      return answer.json() as Promise<Entry[]>;
    });
    return entries;
  };
  const show = async () => {
    const query = input.value.trim();
    if (query === "") return open(false);
    open(true);
    try {
      const found = search(await load(), query);
      if (query !== input.value.trim()) return;
      if (found.length === 0) return say(`Nothing found for “${query}”.`);
      results.replaceChildren(
        ...found.map(([title, heading, url, text], i) => {
          const row = document.createElement("a");
          row.id = `result-${i}`;
          row.href = root + url;
          row.tabIndex = -1;
          row.setAttribute("role", "option");
          const name = document.createElement("b");
          name.append(...marked(heading ? `${title} › ${heading}` : title, query));
          row.append(name, ...marked(excerpt(text, query), query));
          return row;
        }),
      );
      pick(0);
    } catch (error) {
      entries = undefined;
      say(`The search didn't load. ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  input.addEventListener("input", () => void show());
  input.addEventListener("focus", () => void show());
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") pick(at + 1);
    else if (e.key === "ArrowUp") pick(at - 1);
    else if (e.key === "Enter") results.querySelectorAll("a")[at]?.click();
    else if (e.key === "Escape") {
      input.value = "";
      open(false);
      input.blur();
    } else return;
    e.preventDefault();
  });
  results.addEventListener("click", () => {
    open(false);
    closeOverlays();
  });
  document.addEventListener("pointerdown", (e) => {
    if (e.target instanceof Node && !box.contains(e.target)) open(false);
  });
}

function closeOverlays(): void {
  document.querySelector(".bar")?.classList.remove("searching");
  document.querySelector(".list")?.classList.remove("open");
  document.querySelector(".menu")?.setAttribute("aria-expanded", "false");
}

const isDark = () => getComputedStyle(document.documentElement).colorScheme === "dark" || systemDark();
const systemDark = () => !document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches;

interface Mermaid {
  initialize(config: object): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

/** Draws the page's diagrams in the mode it shows; without script, or when it fails, their source stays. */
async function drawDiagrams(root: string): Promise<void> {
  const blocks = document.querySelectorAll<HTMLElement>("pre.mermaid");
  if (blocks.length === 0) return;
  const at = window as unknown as { mermaid?: Mermaid };
  if (!at.mermaid) {
    const script = document.createElement("script");
    script.src = `${root}assets/mermaid.js`;
    await new Promise((resolve, reject) => {
      script.addEventListener("load", resolve);
      script.addEventListener("error", () => reject(new Error("The diagrams' script didn't load")));
      document.head.append(script);
    });
  }
  if (!at.mermaid) throw new Error("The diagrams' script gave no mermaid");
  const probe = document.body.appendChild(document.createElement("i"));
  const colour = (role: string) => {
    probe.style.color = `var(${role})`;
    return getComputedStyle(probe).color;
  };
  const themeVariables = {
    fontFamily: "Figtree, sans-serif",
    fontSize: "14px",
    primaryColor: colour("--pick-surface"),
    primaryTextColor: colour("--fg"),
    primaryBorderColor: colour("--line-control"),
    lineColor: colour("--fg-3"),
    edgeLabelBackground: colour("--surface-raised"),
    tertiaryColor: colour("--surface-high"),
  };
  probe.remove();
  at.mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables,
    flowchart: { useMaxWidth: false },
  });
  await document.fonts.ready;
  for (const [i, block] of blocks.entries()) {
    block.dataset.source ??= block.textContent ?? "";
    block.innerHTML = (await at.mermaid.render(`diagram-${i}`, block.dataset.source)).svg;
    // The sentence before a diagram says what it shows.
    block.querySelector("svg")?.setAttribute("aria-label", block.previousElementSibling?.textContent ?? "Diagram");
  }
}

function start(root: string): void {
  const html = document.documentElement;
  for (const box of document.querySelectorAll<HTMLElement>(".search")) startSearch(box, root);
  const diagrams = () => drawDiagrams(root).catch((error: unknown) => console.error(error));
  void diagrams();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => void diagrams());

  document.querySelector(".theme")?.addEventListener("click", () => {
    const theme = isDark() ? "latte" : "mocha";
    html.dataset.theme = theme;
    localStorage.setItem("theme", theme);
    void diagrams();
  });
  const bar = document.querySelector(".bar");
  const list = document.querySelector(".list");
  const menu = document.querySelector(".menu");
  const field = () => document.querySelector<HTMLInputElement>(".search input");
  document.querySelector(".find")?.addEventListener("click", () => {
    const on = !bar?.classList.contains("searching");
    closeOverlays();
    bar?.classList.toggle("searching", on);
    if (on) field()?.focus();
  });
  menu?.addEventListener("click", () => {
    const on = !list?.classList.contains("open");
    closeOverlays();
    list?.classList.toggle("open", on);
    menu.setAttribute("aria-expanded", String(on));
  });
  list?.addEventListener("click", (e) => {
    if (e.target instanceof HTMLAnchorElement) closeOverlays();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeOverlays();
    if (e.key !== "/" || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    bar?.classList.add("searching");
    field()?.focus();
  });
  // Only the list scrolls to the page's own row: scrollIntoView would move the page too.
  const row = list?.querySelector<HTMLElement>("[aria-current]");
  if (list && row) list.scrollTop = row.offsetTop - list.clientHeight / 2;
}

if (typeof document !== "undefined" && document.body.dataset.root !== undefined) start(document.body.dataset.root);
