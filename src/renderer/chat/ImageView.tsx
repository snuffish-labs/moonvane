import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";

/**
 * An image thumbnail that opens the image at full size. Escape, a click outside or Close shuts it, and focus goes
 * back to the thumbnail.
 */
export function ImageView({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="kd-thumb" aria-label={`View ${alt}`} onClick={() => setOpen(true)}>
        <img src={src} alt={alt} />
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
