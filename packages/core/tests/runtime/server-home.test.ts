import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { Leaves } from "../../src/runtime/server-home.js";

/** A server with one session, `1`, whose work is `size` letters. */
function setup(size = 10) {
  const its = { there: true, works: false, mark: 1, goesOn: 0, fails: false };
  const leaves = new Leaves({
    // Letters that don't pack well, so that they take more than one part.
    pack: async () => {
      if (its.fails) throw new Error("A merge is under way");
      return { work: Array.from({ length: size }, (_, i) => ((i * 7919) % 104_729).toString(36)).join("") };
    },
    isThere: (id) => id === "1" && its.there,
    works: () => its.works,
    mark: () => its.mark,
    stopsTurn: () => {
      its.works = false;
      its.mark += 1;
    },
    goesOn: () => {
      its.goesOn += 1;
    },
    ends: () => {
      its.there = false;
    },
  });
  const all = async () => {
    const parts: Buffer[] = [];
    for (let at = 0, size = 1; at < size; at += parts.at(-1)?.length ?? 0) {
      const part = await leaves.part("1", at);
      parts.push(Buffer.from(part.part, "base64"));
      size = part.size;
    }
    return { parts: parts.length, sent: JSON.parse(gunzipSync(Buffer.concat(parts)).toString()) };
  };
  return { its, leaves, all };
}

it("hands a session over in parts, and ends it once all of it is there", async () => {
  const { its, leaves, all } = setup(1_200_000);
  const { parts, sent } = await all();
  expect(parts).toBeGreaterThan(1);
  expect(sent).toMatchObject({ stopped: false });
  await leaves.left("1");
  expect(its.there).toBe(false);
});

it("stops Claude before it packs, and says that it did", async () => {
  const { its, leaves, all } = setup();
  its.works = true;
  expect((await all()).sent).toMatchObject({ stopped: true });
  await leaves.left("1");
});

it("keeps a session that worked since, and one it packed nothing of", async () => {
  const { its, leaves, all } = setup();
  await all();
  its.mark += 1;
  await expect(leaves.left("1")).rejects.toThrow("It went on there meanwhile");
  await expect(leaves.left("1")).rejects.toThrow("Another session");
  await expect(leaves.part("1", 5)).rejects.toThrow("Another session");
  await expect(leaves.part("2", 0)).rejects.toThrow("isn't running");
  await all();
  leaves.stays();
  await expect(leaves.left("1")).rejects.toThrow("Another session");
  expect(its.there).toBe(true);
  // It was at rest, so nothing has to go on.
  expect(its.goesOn).toBe(0);
});

it("has one that was stopped go on when it can't be packed, or couldn't come after all", async () => {
  const { its, leaves, all } = setup();
  Object.assign(its, { works: true, fails: true });
  await expect(all()).rejects.toThrow("A merge is under way");
  expect(its.goesOn).toBe(1);
  Object.assign(its, { works: true, fails: false });
  await all();
  leaves.stays();
  leaves.stays();
  expect(its.goesOn).toBe(2);
});
