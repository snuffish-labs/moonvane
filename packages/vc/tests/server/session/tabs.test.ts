import { describe, expect, it, vi } from "vitest";
import { Tabs } from "../../../src/server/session/tabs.js";
import type { ServerMsg } from "../../../src/shared/protocol.js";
import { FakeClock } from "../helpers.js";

describe("server/session/tabs.ts Tabs", () => {
  it("says on stderr which tab it dropped when a send fails, and still reaches the other tabs", () => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const tabs = new Tabs(new FakeClock(), { onLost: () => {} });
      const got: ServerMsg[] = [];
      const broken = {
        send: (m: ServerMsg) => {
          if (m.type === "busy" && m.busy) throw new Error("could not be cloned");
        },
      };
      tabs.connect(broken, { type: "busy", busy: false });
      expect(tabs.size).toBe(1);
      tabs.connect({ send: (m) => void got.push(m) }, { type: "busy", busy: false });
      tabs.broadcast({ type: "busy", busy: true });
      expect(tabs.size).toBe(1);
      expect(got.at(-1)).toEqual({ type: "busy", busy: true });
      expect(write).toHaveBeenCalledWith("vc: dropped a tab whose busy message failed: could not be cloned\n");
    } finally {
      write.mockRestore();
    }
  });
});
