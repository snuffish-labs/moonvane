import { expect, it } from "vitest";
import { type AxNode, pageText } from "../../../src/main/app-pane/page-text.js";

type Said = Partial<Record<"name" | "value", string>> & { ignored?: true; is?: Record<string, unknown>; in?: string[] };
/** A node as Chromium gives it; its id is its number too. */
const node = (id: string, role: string, { ignored, is = {}, in: childIds = [], ...said }: Said = {}): AxNode => ({
  ...{ nodeId: id, ignored: ignored === true, role: { value: role }, childIds, backendDOMNodeId: Number(id) },
  ...(said.name !== undefined && { name: { value: said.name } }),
  ...(said.value !== undefined && { value: { value: said.value } }),
  properties: Object.entries(is).map(([name, value]) => ({ name, value: { value } })),
});

it("says each thing once, inside what holds it, with its number and state", () => {
  const { text, names } = pageText([
    node("1", "RootWebArea", { name: "Shop", in: ["2", "3", "7"] }),
    node("2", "heading", { name: "Refund", is: { level: 1 }, in: ["20"] }),
    node("20", "StaticText", { name: "Refund" }),
    node("3", "form", { in: ["4", "5", "6"] }),
    // A frame, and words in pieces.
    node("4", "generic", { in: ["40"] }),
    node("40", "paragraph", { in: ["41", "42"] }),
    node("41", "StaticText", { name: "The total is " }),
    node("42", "strong", { in: ["43"] }),
    node("43", "StaticText", { name: "228.97" }),
    node("5", "checkbox", { name: "Kenya, 500 g", is: { checked: "false", focused: true } }),
    node("6", "textbox", { name: "Why", value: "Broken", in: ["60"] }),
    node("60", "StaticText", { name: "Broken" }),
    node("7", "none", { ignored: true, in: ["70"] }),
    node("70", "button", { name: "Refund 228.97", is: { disabled: true } }),
  ]);
  expect(text.split("\n")).toEqual([
    'heading "Refund" [2] level 1',
    "form [3]",
    "  paragraph [40]",
    '    text "The total is" [41]',
    '    strong "228.97" [42]',
    '  checkbox "Kenya, 500 g" [5] not checked has the keyboard',
    '  textbox "Why" [6] holds "Broken"',
    'button "Refund 228.97" [70] disabled',
  ]);
  expect(names.get(70)).toBe("Refund 228.97");
});

it("names a field without a label by nothing, and not by what it holds", () => {
  const { text, names } = pageText([
    node("1", "RootWebArea", { in: ["2"] }),
    node("2", "textbox", { value: "secret", in: ["3"] }),
    node("3", "StaticText", { name: "secret" }),
  ]);
  expect(text).toBe('textbox [2] holds "secret"');
  expect(names.get(2)).toBe("");
});

it("says the words in something that has a name of its own", () => {
  const { text } = pageText([
    node("1", "RootWebArea", { in: ["2"] }),
    node("2", "alertdialog", { name: "Error", in: ["3"] }),
    node("3", "StaticText", { name: "The card has expired" }),
  ]);
  expect(text).toBe('alertdialog "Error" [2]\n  text "The card has expired" [3]');
});

it("cuts a long page at a whole line and says how much is left", () => {
  const items = Array.from({ length: 2_000 }, (_, i) => String(i + 2));
  const { text } = pageText([
    node("1", "RootWebArea", { in: items }),
    ...items.map((id) => node(id, "button", { name: `Item ${id}` })),
  ]);
  const lines = text.split("\n");
  expect(lines.at(-2)).toMatch(/^button "Item \d+" \[\d+\]$/);
  expect(lines.at(-1)).toBe(`(${2_000 - (lines.length - 1)} more lines of the page aren't shown)`);
  expect(pageText([node("1", "RootWebArea")]).text).toBe("The page is empty.");
});
