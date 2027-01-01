import { useEffect, useRef, useState } from "react";
import { Linking, StyleSheet } from "react-native";
import { WebView } from "react-native-webview";
import { pageAt, type Scanned, staysInside } from "./address";
import { ANSWER_MS } from "./keep-asking";
import { useRoles } from "./parts";

/** WebKit's progress before anything has come. */
const NOTHING_YET = 0.1;

type Props = {
  at: Scanned;
  /** Whether it shows, or stands behind another computer's. */
  on: boolean;
  onOpened: () => void;
  onWaiting: (count: number) => void;
  onOffline: () => void;
  onChecks: () => void;
  onTailscale: () => void;
  onLost: () => void;
  onStranger: () => void;
};

/** MoonVane's own page for a phone (src/renderer/phone), which pairs, follows and answers by itself. */
export function Page({ at, on, onOpened, onWaiting, onOffline, onChecks, onTailscale, onLost, onStranger }: Props) {
  const view = useRef<WebView<object>>(null);
  const late = useRef<ReturnType<typeof setTimeout>>(undefined);
  // WKWebView can still fire onLoad for an HTTP error page right after onHttpError.
  const failed = useRef(false);
  // The code goes from `at` once the page has it, which must not load the page again.
  const [uri] = useState(() => pageAt(at));
  useEffect(() => () => clearTimeout(late.current), []);
  useEffect(() => {
    // The keyboard would stay, and go on writing where you were.
    if (!on) view.current?.injectJavaScript("document.activeElement?.blur(); true;");
  }, [on]);
  const lose = () => {
    failed.current = true;
    clearTimeout(late.current);
    onLost();
  };
  return (
    <WebView<object>
      ref={view}
      style={[styles.page, { backgroundColor: useRoles().surface }]}
      source={{ uri }}
      // The page asks for this name to know that it isn't in Safari.
      applicationNameForUserAgent="MoonVaneApp"
      originWhitelist={["https://*"]}
      onShouldStartLoadWithRequest={({ url }) => {
        if (staysInside(url, at.host)) return true;
        if (/^https?:/.test(url)) Linking.openURL(url).catch((err: unknown) => console.error(err));
        return false;
      }}
      // The page says how many cards wait, that it went offline, or asks for Tailscale / 3 checks (src/renderer/phone/in-app.ts).
      onMessage={({ nativeEvent }) => {
        const { data } = nativeEvent;
        if (/^\d{1,4}$/.test(data)) onWaiting(Number(data));
        else if (data === "offline") onOffline();
        else if (data === "checks") onChecks();
        else if (data === "tailscale") onTailscale();
      }}
      // The page keeps clear of the home bar itself.
      contentInsetAdjustmentBehavior="never"
      bounces={false}
      // iOS ends the page's process when it needs the memory, which leaves a blank view.
      onContentProcessDidTerminate={() => view.current?.reload()}
      // iOS itself waits a minute for a computer that sleeps, on an empty page.
      onLoadStart={() => {
        failed.current = false;
        clearTimeout(late.current);
        late.current = setTimeout(lose, ANSWER_MS);
      }}
      onLoadProgress={({ nativeEvent }) => {
        if (nativeEvent.progress > NOTHING_YET) clearTimeout(late.current);
      }}
      onLoad={({ nativeEvent }) => {
        clearTimeout(late.current);
        if (failed.current) return;
        if (nativeEvent.title === "MoonVane") onOpened();
        else onStranger();
      }}
      onError={lose}
      // Tailscale answers for the computer when MoonVane doesn't.
      onHttpError={lose}
    />
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
