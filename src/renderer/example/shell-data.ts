// The terminals of an example session: what each shows, and what its made-up shell says to a line you type. The example's
// bridge plays main's part (bridge.ts).

/** What a line you type gets: what is printed, and whether the command asks something and waits for a line itself. */
type Said = { says: string; asks?: true };

export interface ExampleShell {
  prompt: string;
  /** The terminals that are open already, by the command that runs in each and what it printed. */
  open: { doing: string | null; text: string; ended?: string }[];
  answers: Record<string, Said>;
}

const PROMPT = "\x1b[37m~/work/shop-web\x1b[0m \x1b[34mfix/cart-rounding\x1b[0m $ ";
const HUNK = [
  "diff --git a/src/cart/total.ts b/src/cart/total.ts",
  "\x1b[34m@@ -14,6 +14,6 @@ export function total(lines) {\x1b[0m",
  "\x1b[31m-  return lines.map(rounded).reduce(add, 0);\x1b[0m",
  "\x1b[32m+  return round(lines.reduce(add, 0));\x1b[0m",
  "\x1b[34m(1/3) Stage this hunk [y,n,q,a,d,e,?]?\x1b[0m ",
].join("\r\n");

export const shell = (now: Partial<ExampleShell> = {}): ExampleShell => ({
  ...{ prompt: PROMPT, open: [] },
  answers: {
    "git add -p": { says: HUNK, asks: true },
    y: { says: "" },
    "git status --short": { says: "\x1b[32mM\x1b[0m  src/cart/total.ts\r\n" },
  },
  ...now,
});

/** Two at work: one that asks which part of a file to keep, and the shop's own server. */
export const twoShells = (): ExampleShell =>
  shell({
    open: [
      {
        doing: "npm run dev",
        text: "  VITE v8.0.3  ready in 412 ms\r\n\r\n  Local: \x1b[36mhttp://localhost:5173/\x1b[0m\r\n",
      },
      { doing: "git add -p", text: `${PROMPT}git add -p\r\n${HUNK}` },
    ],
  });
