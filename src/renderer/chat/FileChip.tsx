import { Button } from "../../ui/components/Button.js";
import { fileName, sizeWords } from "./files.js";

/**
 * A file attached to a message: its name, and its size while it waits in the message box, with × to remove it there.
 * Its full path shows on hover.
 */
export function FileChip({ path, size, onRemove }: { path: string; size?: number | undefined; onRemove?: () => void }) {
  const name = fileName(path);
  return (
    <span className="kd-file-chip" title={path}>
      <span className="kd-file-chip-name">{name}</span>
      {size !== undefined && <span className="kd-file-chip-size">{sizeWords(size)}</span>}
      {onRemove && (
        <Button variant="quiet" aria-label={`Remove ${name}`} onClick={onRemove}>
          ×
        </Button>
      )}
    </span>
  );
}
