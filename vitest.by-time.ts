import { BaseSequencer, type TestSpecification } from "vitest/node";

type SecondsOf = (file: string) => number;

/** Deals files out to CI's jobs: the longest first, each to the job with the least to do so far. */
export function deal(files: readonly string[], jobs: number, secondsOf: SecondsOf): string[][] {
  const dealt = Array.from({ length: jobs }, () => ({ files: [] as string[], seconds: 0 }));
  // By name where the times are the same, so every job deals alike.
  const longestFirst = [...files].sort((a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : 1));
  for (const file of longestFirst) {
    const least = dealt.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.files.push(file);
    least.seconds += secondsOf(file);
  }
  return dealt.map((job) => job.files);
}

/** Deals the files out by how long they take, and starts the longest first, so CI's jobs end together. */
export const byTime = (secondsOf: SecondsOf) =>
  class extends BaseSequencer {
    override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
      const { shard } = this.ctx.config;
      if (!shard) return files;
      const names = files.map((file) => file.moduleId);
      const mine = new Set(deal(names, shard.count, secondsOf)[shard.index - 1]);
      return files.filter((file) => mine.has(file.moduleId));
    }

    override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
      return [...files].sort((a, b) => secondsOf(b.moduleId) - secondsOf(a.moduleId));
    }
  };
