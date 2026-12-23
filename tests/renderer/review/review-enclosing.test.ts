import { describe, expect, it } from "vitest";
import { enclosingAt } from "../../../src/renderer/review/enclosing.js";
import { colourLines } from "../../../src/renderer/review/highlight.js";

/** The declarations around the line that holds `marker`, as the sticky line names them, with their line numbers. */
async function around(code: string, lang: string, marker: string) {
  const lines = await colourLines(code, lang);
  const at = code.split("\n").findIndex((l) => l.includes(marker));
  return enclosingAt(lines, at).map((s) => `${s.at + 1} ${s.label}`);
}

const csharp = `namespace Audit.Cli;

public sealed class SensitiveAuditBackfillCommand : Command
{
    public SensitiveAuditBackfillCommand(IScanner scanner)
    {
        var limitOption = OperationCommandOptions.Limit("Maximum distinct texts");
        Options.Add(limitOption);
        if (dryRun)
        {
            Log("dry run");
        }
    }

    private sealed class Batch
    {
        public int Size() => 50;
        public void Run()
        {
            Scan();
        }
    }
}`;

const typescript = `import { queue } from "./queue";

export class PaymentRetryWorker {
  async run(order: Order): Promise<void> {
    if (isRetryable(order.code)) {
      await queue.add("retry", { orderId: order.id });
    }
  }
}

export function retryAfter(attempt: number): number {
  const later = (n: number) => {
    return n * 2;
  };
  return later(attempt);
}`;

const python = `import time

class Worker(Base):
    def run(self, order):
        if is_retryable(order.code):
            self.queue.add("retry")

    def wait(self):

        time.sleep(1)

def top(x):
    return go(x)`;

describe("the declarations around a line", () => {
  it("finds C#'s class and constructor, past a statement that calls a method and a block of its own", async () => {
    expect(await around(csharp, "csharp", 'Log("dry run")')).toEqual([
      "3 public sealed class SensitiveAuditBackfillCommand : Command",
      "5 public SensitiveAuditBackfillCommand(…)",
    ]);
  });

  it("names what each declaration declares, for sticky scroll to show in --fg", async () => {
    const lines = await colourLines(csharp, "csharp");
    const at = csharp.split("\n").findIndex((l) => l.includes('Log("dry run")'));
    expect(enclosingAt(lines, at).map((s) => s.name)).toEqual([
      "SensitiveAuditBackfillCommand",
      "SensitiveAuditBackfillCommand",
    ]);
  });

  it("finds a method in a class nested in a class, not the sibling before it", async () => {
    expect(await around(csharp, "csharp", "Scan();")).toEqual([
      "3 public sealed class SensitiveAuditBackfillCommand : Command",
      "15 private sealed class Batch",
      "18 public void Run()",
    ]);
  });

  it("finds TypeScript's class and method, and a function and the arrow function inside it", async () => {
    expect(await around(typescript, "typescript", "queue.add")).toEqual([
      "3 export class PaymentRetryWorker",
      "4 async run(…)",
    ]);
    expect(await around(typescript, "typescript", "return n * 2")).toEqual([
      "11 export function retryAfter(…)",
      "12 const later = (…)",
    ]);
  });

  it("finds Python's class and method by indentation, and a blank line belongs to the code after it", async () => {
    expect(await around(python, "python", "self.queue")).toEqual(["3 class Worker(…)", "4 def run(…)"]);
    const lines = await colourLines(python, "python");
    expect(enclosingAt(lines, 8).map((s) => s.label)).toEqual(["class Worker(…)", "def wait(…)"]);
  });

  it("passes over control flow and calls, which C# names like methods", async () => {
    const code = `class A
{
    void M()
    {
        if (IsReady(order))
        {
            Run();
        }
        foreach (var x in Items())
        {
            Use(x);
        }
        Options.Add(
            limitOption);
    }
}`;
    expect(await around(code, "csharp", "Run();")).toEqual(["1 class A", "3 void M()"]);
    expect(await around(code, "csharp", "Use(x)")).toEqual(["1 class A", "3 void M()"]);
    expect(await around(code, "csharp", "limitOption")).toEqual(["1 class A", "3 void M()"]);
  });

  it("finds a declaration whose parameters wrap onto lines of their own", async () => {
    const ts = `class W {
  async run(
    order: Order,
  ): Promise<void> {
    go();
  }
}`;
    expect(await around(ts, "typescript", "go();")).toEqual(["1 class W", "2 async run(…)"]);
    const py = `class W:
    def run(
        self,
    ) -> None:
        go()`;
    expect(await around(py, "python", "go()")).toEqual(["1 class W", "2 def run(…)"]);
  });

  it("looks past directives, comments and strings at column 0 inside a body", async () => {
    const cs = `class A
{
    void M()
    {
#if DEBUG
        Log();
#endif
// Run(old);
        Run();
    }
}`;
    expect(await around(cs, "csharp", "Run();")).toEqual(["1 class A", "3 void M()"]);
    const ts = `class W {
  run() {
    const text = \`first
second\`;
    go(text);
  }
}`;
    expect(await around(ts, "typescript", "go(text)")).toEqual(["1 class W", "2 run()"]);
    // Neither a doc comment's tags and types nor the names in a template string make its line code.
    const named = `class W {
  run() {
/**
 * @param {Crate} crate - what to pick
 */
    const text = \`first
\${crate.kind} of \${crate.size + 1}\`;
    go(text);
  }
}`;
    expect(await around(named, "typescript", "go(text)")).toEqual(["1 class W", "2 run()"]);
  });

  it("finds nothing at the top level, or for a file with no grammar", async () => {
    expect(await around(typescript, "typescript", "export class PaymentRetryWorker")).toEqual([]);
    expect(await around(python, "python", "import time")).toEqual([]);
    const plain = typescript.split("\n").map((text) => [{ text }]);
    expect(enclosingAt(plain, 5)).toEqual([]);
  });
});
