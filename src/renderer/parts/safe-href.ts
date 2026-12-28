// Which addresses in what someone else wrote may open.

const OPENS = /^(https?|mailto):$/;

/** The address of a link that may open, outside the app; null for a script's, a `data:` or a page's own. */
export function safeHref(href: string | null): string | null {
  return href && URL.canParse(href) && OPENS.test(new URL(href).protocol) ? href : null;
}
