// An app's window in words, by rows: what stands together of one kind shares a row (board CU-read).

import type { ReadPart } from "../../shared/other-app.js";

/** Kinds by the role an app gives a part, the first that fits. */
const KINDS: [RegExp, one: string, more: string][] = [
  [/slider|spin|scroll bar|progress|level/, "Number", "Numbers"],
  [/check|radio|switch/, "Switch", "Switches"],
  [/button/, "Button", "Buttons"],
  [/menu/, "Menu", "Menus"],
  [/text box|^text$|entry|password|combo/, "Field", "Fields"],
  [/tab$/, "Tab", "Tabs"],
  [/link/, "Link", "Links"],
  [/item|cell|row/, "Item", "Items"],
  [/label|static|heading|paragraph/, "Text", "Text"],
  [/^/, "Group", "Groups"],
];

export interface ReadRow {
  kind: string;
  label: string;
  /** Each part with its number in the window. */
  parts: [ReadPart, number][];
}

export function rowsOf(parts: ReadPart[]): ReadRow[] {
  const rows: ReadRow[] = [];
  for (const [on, part] of parts.entries()) {
    const [, kind, many] = KINDS.find(([role]) => role.test(part.role)) as (typeof KINDS)[number];
    const last = rows.at(-1);
    if (last?.kind !== kind) rows.push({ kind, label: kind, parts: [[part, on]] });
    else {
      last.parts.push([part, on]);
      last.label = many;
    }
  }
  return rows;
}
