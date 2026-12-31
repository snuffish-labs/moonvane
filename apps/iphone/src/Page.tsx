import { useRef } from "react";
import { Linking, StyleSheet } from "react-native";
import { WebView } from "react-native-webview";
import { pageAt, type Scanned, staysInside } from "./address";

/** MoonVane's own page for a phone (src/renderer/phone), which pairs, follows and answers by itself. */
export function Page({ at, onLost }: { at: Scanned; onLost: (why: string) => void }) {
  const view = useRef<WebView<object>>(null);
  return (
    <WebView<object>
      ref={view}
      style={styles.page}
      source={{ uri: pageAt(at) }}
      // The page asks for this name to know that it isn't in Safari.
      applicationNameForUserAgent="MoonVaneApp"
      originWhitelist={["https://*"]}
      onShouldStartLoadWithRequest={({ url }) => {
        if (staysInside(url, at.host)) return true;
        if (/^https?:/.test(url)) Linking.openURL(url).catch((err: unknown) => console.error(err));
        return false;
      }}
      // The page keeps clear of the notch and the home bar itself.
      contentInsetAdjustmentBehavior="never"
      bounces={false}
      // iOS ends the page's process when it needs the memory, which leaves a blank view.
      onContentProcessDidTerminate={() => view.current?.reload()}
      onError={({ nativeEvent }) => onLost(nativeEvent.description)}
    />
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: "transparent" } });
