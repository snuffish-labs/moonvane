// Settings › Code and diffs' preview (board SE-code): a small made-up diff, drawn as a review draws it.

import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import type { CodeLook } from "../../shared/settings.js";
import { CodeLooks, codeLookCss } from "../review/code-look.js";
import { FileDiffView } from "../review/FileDiffView.js";

const kinds = { "+": "add", "-": "del", " ": "context" } as const;

/** Its last line is indented with tabs and long, so Tab width and Wrap long lines show too. */
const SAMPLE = `+    /// that is full is skipped (<c>RoomFullException</c>), not waited for.
+    /// </summary>
-    public async Task<AllocationResult> AllocateAsync(Harvest harvest)
+    public async Task<AllocationResult> AllocateAsync(
+        Harvest harvest,
+        CancellationToken ct)
     {
-        var pallets = harvest.Crates.Chunk(40).ToImmutableArray();
+        var pallets = harvest.Crates.Chunk(MaxCratesPerPallet).ToImmutableArray();
         var booked = new List<Booking>(pallets.Length);
 
         foreach (var pallet in pallets)
         {
 \t\t\tvar room = await _rooms.FindColdestWithSpaceAsync(harvest.Fruit, pallet.Length, harvest.PickedAt, ct) ?? throw new RoomFullException(harvest.Fruit, pallet.Length);`;

const START = { old: 18, new: 26 };

function sample(): FileDiff {
  const at = { ...START };
  const lines = SAMPLE.split("\n").map((l): Line => {
    const kind = kinds[l[0] as keyof typeof kinds];
    return {
      kind,
      text: l.slice(1),
      ...(kind !== "add" && { old: at.old++ }),
      ...(kind !== "del" && { new: at.new++ }),
    };
  });
  const hunk = {
    ...{ oldStart: START.old, oldLines: at.old - START.old, newStart: START.new, newLines: at.new - START.new },
    ...{ section: "", lines },
  };
  const count = (kind: Line["kind"]) => lines.filter((l) => l.kind === kind).length;
  return {
    ...{ path: "CrateAllocator.cs", status: "modified", binary: false, blob: null, hunks: [hunk] },
    ...{ added: count("add"), removed: count("del") },
  };
}

const FILE = sample();

/** Only to look at: nothing in it takes the focus, a press or a key. */
export function CodePreview({ look }: { look: CodeLook }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Preview</h2>
      <div
        className="kd-settings-code kd-review-diffs"
        role="img"
        aria-label="A small diff, drawn with the settings below"
        style={codeLookCss(look)}
      >
        <div inert>
          <CodeLooks value={look}>
            <FileDiffView
              file={FILE}
              folded={false}
              split={look.diffLayout === "split"}
              keepDrawn
              lines={() => Promise.resolve([])}
            />
          </CodeLooks>
        </div>
      </div>
    </div>
  );
}
