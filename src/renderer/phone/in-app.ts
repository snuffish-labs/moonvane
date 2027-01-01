declare global {
  interface Window {
    /** What the app's web view gives its page, to say something to the app. */
    ReactNativeWebView?: { postMessage: (said: string) => void };
  }
}

/** The iPhone app (apps/iphone) shows this page and adds its name to Safari's. */
export const inApp = () => navigator.userAgent.includes("MoonVaneApp");

/** Tells the app how many cards wait here, or that the computer can't be reached (boards IA-computers, IA-computers-mid-lost). */
export function tellApp(waiting: number, offline = false): void {
  window.ReactNativeWebView?.postMessage(offline ? "offline" : String(waiting));
}

/** Asks the iPhone app to open Tailscale or show its three-step Can't reach checklist. */
export function askApp(action: "tailscale" | "checks"): void {
  window.ReactNativeWebView?.postMessage(action);
}
