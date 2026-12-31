declare global {
  interface Window {
    /** What the app's web view gives its page, to say something to the app. */
    ReactNativeWebView?: { postMessage: (said: string) => void };
  }
}

/** The iPhone app (apps/iphone) shows this page and adds its name to Safari's. */
export const inApp = () => navigator.userAgent.includes("MoonVaneApp");

/** Tells the app how many cards wait here, for its row of computers (board IA-computers). */
export function tellApp(waiting: number): void {
  window.ReactNativeWebView?.postMessage(String(waiting));
}
