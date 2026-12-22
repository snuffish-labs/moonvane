import { type DslNode, type JsonObject, printSurface } from "@moonvane/dsl";
import { Copy } from "lucide-react";
import { copyText, ReportButton } from "../../ui/components/ReportButton.js";

/** Copies a surface as it is now, patches included, as DSL source to use in another session or as a template. */
export function CopyDslButton({ surface, data }: { surface: DslNode; data: JsonObject }) {
  return (
    <ReportButton
      label="Copy DSL"
      icon={<Copy className="kd-surf-icon" aria-hidden="true" />}
      variant="quiet"
      run={() => copyText(printSurface(surface, data), "Copied.", "the DSL")}
    />
  );
}
