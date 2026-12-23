/** A file or folder name from a title: `Checkout rewrite` is `checkout-rewrite`; `otherwise` when no letter is left. */
export function slug(title: string, otherwise: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return s || otherwise;
}
