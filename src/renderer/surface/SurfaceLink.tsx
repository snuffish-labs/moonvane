// A link from a surface to a web page.

import type { AnchorHTMLAttributes } from "react";

/**
 * Opens `href` in the browser, by the rule every link follows: main lets it through only right after a click or Enter.
 * The address is always in its tooltip, since Claude wrote the text and the page can be anywhere.
 */
export function SurfaceLink({
  href,
  title,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a {...rest} href={href} title={title ? `${title}\n${href}` : href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}
