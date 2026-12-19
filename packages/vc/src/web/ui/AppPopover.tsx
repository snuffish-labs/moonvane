import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import type { ReactNode } from "react";

export interface AppPopoverProps {
  /** The trigger button's content. */
  trigger: ReactNode;
  /**
   * Names the trigger button, and the popover too unless `popupLabel` is given. Leave it off when the trigger's own
   * text names it: an aria-label must contain the button's visible text, its key chip too (WCAG 2.5.3).
   */
  label?: string;
  popupLabel?: string;
  /** Class names for the trigger button. */
  triggerClassName?: string;
  /** Extra class names on the popup, after `app-pop`. */
  className?: string;
  /** Controlled open state. Leave both `open` and `onOpenChange` off for an uncontrolled popover. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Stays open when focus or the pointer goes elsewhere: only Escape and the trigger close it.
   * For a popover holding unsent work, or one a permission prompt may steal focus from.
   */
  sticky?: boolean;
  align?: "start" | "center" | "end";
  children: ReactNode;
}

/**
 * The app's small anchored panel (usage, alerts, inbox, session settings) on ui-sdk's Popover.
 * Non-modal: it closes on focus-out, window blur and outside press, which `sticky` turns off.
 */
export function AppPopover({
  trigger,
  label,
  popupLabel,
  triggerClassName,
  className,
  open,
  onOpenChange,
  sticky = false,
  align = "end",
  children,
}: AppPopoverProps) {
  const contentLabel = popupLabel ?? label;
  return (
    <Popover
      {...(open !== undefined ? { open } : {})}
      onOpenChange={(next, details) => {
        if (
          !next &&
          sticky &&
          (details.reason === "focus-out" || details.reason === "window-blur" || details.reason === "outside-press")
        ) {
          details.cancel();
          return;
        }
        onOpenChange?.(next);
      }}
    >
      <PopoverTrigger
        {...(triggerClassName !== undefined ? { className: triggerClassName } : {})}
        {...(label !== undefined ? { "aria-label": label } : {})}
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        className={className ? `app-pop ${className}` : "app-pop"}
        {...(contentLabel !== undefined ? { "aria-label": contentLabel } : {})}
        side="bottom"
        align={align}
        sideOffset={5}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
