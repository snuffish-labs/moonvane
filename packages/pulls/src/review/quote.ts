/**
 * The code a comment on a part of its lines, `selected`, quotes on GitHub, which marks whole lines only: where the part
 * starts and where it ends, a line each. Null when it holds nothing but space. The box you write in shows the same.
 */
export function quoteOf(selected: string): string | null {
  const lines = selected.split("\n").map((l) => l.trim());
  const start = lines.findIndex((l) => l !== "");
  const end = lines.findLastIndex((l) => l !== "");
  if (start === -1) return null;
  if (start === end) return lines[start] ?? null;
  return `${lines[start]}\n${end - start > 1 ? "… " : ""}${lines[end]}`;
}
