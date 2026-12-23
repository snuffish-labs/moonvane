import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type ComponentProps, useState } from "react";
import { Button } from "../../ui/components/Button.js";

/**
 * An image thumbnail that opens the image at full size. Escape, a click outside or Close shuts it, and focus goes
 * back to the thumbnail.
 */
export function ImageView(props: { src: string; alt: string } & Pick<ComponentProps<"img">, "onLoad" | "onError">) {
  const { src, alt, onLoad, onError } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="kd-thumb" aria-label={`View ${alt}`} onClick={() => setOpen(true)}>
        <img src={src} alt={alt} onLoad={onLoad} onError={onError} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogBackdrop className="kd-scrim" />
        <DialogContent className="kd-image-viewer" aria-label={alt}>
          <div className="kd-preview-bar">
            <span className="kd-preview-lang">{alt}</span>
            <Button variant="quiet" kbd="Esc" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
          <img className="kd-image-viewer-img" src={src} alt={alt} />
        </DialogContent>
      </Dialog>
    </>
  );
}
