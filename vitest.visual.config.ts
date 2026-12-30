import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { deal, secondsOf } from "./tests/visual/deal.ts";

/** Deals the files out by how long they take, and starts the longest first, so CI's jobs end together. */
class ByTime extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return files;
    const names = files.map((file) => file.moduleId);
    const mine = new Set(deal(names, shard.count)[shard.index - 1]);
    return files.filter((file) => mine.has(file.moduleId));
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return [...files].sort((a, b) => secondsOf(b.moduleId) - secondsOf(a.moduleId));
  }
}

export default defineConfig({
  test: {
    include: ["tests/visual/**/*.visual.test.ts"],
    environment: "node",
    sequence: { sequencer: ByTime },
    // Each test drives a real browser over the whole gallery: 3 seconds alone, and over 15 beside the other files.
    testTimeout: 60_000,
    // A busy runner can take over 2 seconds for one look at the page, and a poll gives up after 1 unless told otherwise.
    expect: { poll: { timeout: 10_000 } },
    // How many `it.concurrent` tests of a file run at once. More of them slow the files beside it.
    maxConcurrency: 2,
  },
});
