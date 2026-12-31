import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Scanned } from "./address";
import { Connect } from "./Connect";
import { keepHost, keptHost } from "./kept-host";
import { Lost } from "./Lost";
import { Page } from "./Page";

export function App() {
  const [at, setAt] = useState<Scanned | null>(() => {
    const host = keptHost();
    return host === null ? null : { host, code: null };
  });
  const [lost, setLost] = useState(false);
  const found = useCallback((next: Scanned) => {
    setLost(false);
    setAt(next);
  }, []);
  // Kept only now, so that a wrong address isn't what the app opens next time. The code works once.
  const opened = (host: string) => {
    keepHost(host);
    setAt({ host, code: null });
  };
  const stranger = (host: string) => {
    setAt(null);
    Alert.alert("That isn't MoonVane", `Something else answers at ${host}.`);
  };
  const reached = useCallback(() => setLost(false), []);
  return (
    <SafeAreaProvider>
      {at === null && <Connect onFound={found} />}
      {at && lost && <Lost host={at.host} onReached={reached} onOther={() => setAt(null)} />}
      {at && !lost && (
        <Page
          at={at}
          onOpened={() => opened(at.host)}
          onLost={() => setLost(true)}
          onStranger={() => stranger(at.host)}
        />
      )}
    </SafeAreaProvider>
  );
}
