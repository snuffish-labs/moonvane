import { useCallback, useState } from "react";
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
    keepHost(next.host);
    setLost(false);
    setAt(next);
  }, []);
  const reached = useCallback(() => setLost(false), []);
  const gone = useCallback(() => setLost(true), []);
  return (
    <SafeAreaProvider>
      {at === null && <Connect onFound={found} />}
      {at && lost && <Lost host={at.host} onReached={reached} onOther={() => setAt(null)} />}
      {at && !lost && <Page at={at} onLost={gone} />}
    </SafeAreaProvider>
  );
}
