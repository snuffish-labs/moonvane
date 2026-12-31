// A stand-in for the terminal, which keeps what a view writes to it.
import { PassThrough } from "node:stream";
import { expect, vi } from "vitest";
import type { Terminal } from "../../src/server/view/terminal.js";

export function terminal() {
  const input = Object.assign(new PassThrough(), {
    raw: false,
    setRawMode: (on: boolean) => Object.assign(input, { raw: on }),
  });
  const output = Object.assign(new PassThrough(), { columns: 100, rows: 24, getColorDepth: () => 24 });
  let all = "";
  output.on("data", (data: Buffer) => {
    all += data.toString();
  });
  const text = () => {
    const last = all.slice(all.lastIndexOf("\x1b[H"));
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the colours that the view writes.
    return last.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, "");
  };
  const shows = (what: string | RegExp) => vi.waitFor(() => expect(text()).toMatch(what), { timeout: 4000 });
  return { input, output, all: () => all, text, shows, terminal: { input, output } as unknown as Terminal };
}
