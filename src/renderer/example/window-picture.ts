// Send feedback's picture of the window. Main takes it from the screen; the example draws its own page as one.

/** Written on each element as they came out: read back, a rule loses a shorthand that names a variable. */
const LAID_OUT = ["display", "width", "height", "padding", "margin", "gap", "grid-template", "overflow", "border"];
const DRAWN = ["border-radius", "background", "color", "font", "opacity", "position", "inset"];

/** The page as it is now, as an SVG image that needs nothing from outside itself. */
export function pictureOfPage(): string {
  const { innerWidth: width, innerHeight: height } = window;
  const css = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText));
  const text = (node: Node) => new XMLSerializer().serializeToString(node);
  const body = document.body.cloneNode(true) as HTMLElement;
  const copies = [body, ...body.querySelectorAll<HTMLElement>("*")];
  for (const [i, el] of [document.body, ...document.body.querySelectorAll("*")].entries()) {
    const now = getComputedStyle(el);
    if (el.namespaceURI === body.namespaceURI)
      for (const name of [...LAID_OUT, ...DRAWN]) copies[i]?.style.setProperty(name, now.getPropertyValue(name));
  }
  for (const script of body.querySelectorAll("script")) script.remove();
  const { colorScheme } = getComputedStyle(document.documentElement);
  const rules = new Text(`${css.join("\n")} * { animation: none !important; }`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="color-scheme: ${colorScheme}"><style>${text(rules)}</style><foreignObject width="100%" height="100%">${text(body)}</foreignObject></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
