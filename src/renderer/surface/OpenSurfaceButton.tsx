import type { DslNode, JsonObject } from "@moonvane/dsl";
import { MessageSquarePlus } from "lucide-react";
import { type Report, ReportButton } from "../../ui/components/ReportButton.js";
import { errorText } from "../window/actions.js";
import { reopenMessage } from "./reopen-message.js";

/** Shows a surface again in another session: `open` takes the message that asks Claude for it there. */
export function OpenSurfaceButton(props: {
  label: string;
  variant: "quiet" | "secondary";
  surface: DslNode;
  data: JsonObject;
  open: (message: string) => Promise<void>;
}) {
  const run = async (): Promise<Report | null> => {
    try {
      await props.open(reopenMessage(props.surface, props.data));
      return null;
    } catch (err) {
      return { text: `Couldn't open the surface: ${errorText(err)}`, failed: true };
    }
  };
  const icon = <MessageSquarePlus className="kd-surf-icon" aria-hidden="true" />;
  return <ReportButton label={props.label} icon={icon} variant={props.variant} run={run} />;
}
