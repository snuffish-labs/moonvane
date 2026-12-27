import { type DslNode, type JsonObject, printSurface } from "@moonvane/dsl";
import { BookmarkPlus } from "lucide-react";
import { type Report, ReportButton } from "../../ui/components/ReportButton.js";
import { errorText } from "../error-text.js";
import { type SurfaceHost, useSurfaceHost } from "./host.js";

async function save({ saveTemplate }: SurfaceHost, cwd: string, dsl: string): Promise<Report> {
  try {
    return { text: `Saved as ${await saveTemplate(cwd, dsl)}.`, failed: false };
  } catch (err) {
    return { text: `Couldn't save the template: ${errorText(err)}`, failed: true };
  }
}

/** Saves a surface as it is now to its project's kit, where new sessions in `cwd` find it as a template. */
export function SaveTemplateButton(props: { cwd: string; surface: DslNode; data: JsonObject }) {
  const host = useSurfaceHost();
  return (
    <ReportButton
      label="Save as template"
      icon={<BookmarkPlus className="kd-surf-icon" aria-hidden="true" />}
      variant="quiet"
      run={() => save(host, props.cwd, printSurface(props.surface, props.data))}
    />
  );
}
