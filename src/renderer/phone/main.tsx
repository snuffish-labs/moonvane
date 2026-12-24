// The page a phone gets from MoonVane over Tailscale (decision 1651): a fourth entry of the renderer build, served by
// src/main/phone/phone-door.ts, not on app://kladler. It has no preload; all it knows comes over that port.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../ui/fonts.js";
import "../../ui/tokens.css";
import "../../ui/components.css";
import "../../ui/spark.css";
import "./phone.css";
import { errorText } from "../error-text.js";
import { PhonePage } from "./PhonePage.js";

const root = document.getElementById("root");
if (!root) throw new Error("The phone's page has no #root");
createRoot(root, {
  // The window's ErrorBoundary logs through a preload, which this page doesn't have.
  onUncaughtError(err) {
    root.textContent = `MoonVane couldn't show this page. ${errorText(err)}`;
  },
}).render(
  <StrictMode>
    <PhonePage />
  </StrictMode>,
);
