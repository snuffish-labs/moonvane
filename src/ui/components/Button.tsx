import type { ButtonHTMLAttributes, Ref } from "react";
import { Kbd } from "./Kbd.js";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: one per card or dialog. secondary: edged. quiet: toolbars. */
  variant: "primary" | "secondary" | "quiet";
  /** The shortcut, shown as the button's last child. */
  kbd?: string;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant, kbd, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button {...rest} type={type} className="kd-button" data-variant={variant}>
      {children}
      {kbd && <Kbd keys={kbd} />}
    </button>
  );
}
