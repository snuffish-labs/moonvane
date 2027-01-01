// What the setup looks at before it changes anything. The rest needs root and systemd: scripts/try-server.sh.
import { createServer } from "node:net";
import { expect, it, vi } from "vitest";
import { checkPort, takePhonesAddress } from "../../src/server/install.js";

it("sets nothing up while something else has the phones' port", async () => {
  const other = createServer();
  const port = await new Promise<number>((resolve) => {
    other.listen(0, "127.0.0.1", () => resolve((other.address() as { port: number }).port));
  });
  await expect(checkPort(port)).rejects.toThrow(`Something uses 127.0.0.1:${port}`);
  await new Promise((resolve) => other.close(resolve));
  await expect(checkPort(port)).resolves.toBeUndefined();
});

it("removes nothing while Tailscale, stopped, may still bring a phone here", async () => {
  const stop = vi.fn(async () => undefined);
  await expect(takePhonesAddress({ state: async () => ({ state: "stopped" }), stop })).rejects.toThrow(
    "Nothing is removed yet",
  );
  await takePhonesAddress({ state: async () => ({ state: "missing" }), stop });
  expect(stop).not.toHaveBeenCalled();
  await takePhonesAddress({ state: async () => ({ state: "running", host: "north.example.ts.net" }), stop });
  expect(stop).toHaveBeenCalledWith("north.example.ts.net", 47831);
});
