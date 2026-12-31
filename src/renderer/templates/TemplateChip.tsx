// The template a new session's surface starts from, on the message box (plan LB6, board LB-home).

import { Bookmark } from "lucide-react";
import { Button } from "../../ui/components/Button.js";
import "./template-chip.css";

export function TemplateChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="kd-file-chip kd-template-chip">
      <Bookmark size={14} aria-hidden="true" />
      <span className="kd-file-chip-name">{name}</span>
      <span className="kd-file-chip-size">template</span>
      <Button variant="quiet" aria-label={`Start without ${name}`} onClick={onRemove}>
        ×
      </Button>
    </span>
  );
}
