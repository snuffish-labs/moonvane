import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { nameOf, type Scanned } from "./address";
import { Computers } from "./Computers";
import { Connect } from "./Connect";
import { keepComputers, keptComputers } from "./kept-computers";
import { Lost, openTailscale } from "./Lost";
import { Page } from "./Page";
import { useRoles } from "./parts";

type Computer = Scanned & {
  /** Goes up when its page has to load anew, with another code. */
  round: number;
  /** It has shown MoonVane's page. Kept only then, so that a wrong address isn't in the row the next time. */
  opened: boolean;
  /** Initial load failed: Lost replaces Page until it answers again. */
  lost: boolean;
  /** Unreachable now (either on load or mid-session), shown as a dot on its tab. */
  offline: boolean;
  /** The 3-step checklist opened from mid-session 3 checks, overlaid so Page keeps its last list. */
  checking: boolean;
  waiting: number;
};

export function App() {
  const [kept] = useState(keptComputers);
  const [computers, setComputers] = useState<Computer[]>(() =>
    kept.hosts.map((host) => ({
      host,
      code: null,
      round: 0,
      opened: true,
      lost: false,
      offline: false,
      checking: false,
      waiting: 0,
    })),
  );
  /** Null while the first or another computer is being connected. */
  const [shown, setShown] = useState(kept.shown);

  const hosts = computers.filter(({ opened }) => opened).map(({ host }) => host);
  const last = useRef(kept.shown);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `hosts` is another array each time, with the same words.
  useEffect(() => {
    // Not one that is still being connected: the app would open on it without having seen it.
    if (shown !== null && hosts.includes(shown)) last.current = shown;
    keepComputers({ shown: hosts.find((host) => host === last.current) ?? null, hosts });
  }, [shown, hosts.join()]);

  const change = useCallback((host: string, to: Partial<Computer>) => {
    setComputers((was) => was.map((one) => (one.host === host ? { ...one, ...to } : one)));
  }, []);
  const found = useCallback(({ host, code }: Scanned) => {
    setComputers((was) => {
      const fresh = { host, code, round: 0, opened: false, lost: false, offline: false, checking: false, waiting: 0 };
      if (!was.some((one) => one.host === host)) return [...was, fresh];
      return was.map((one) =>
        one.host === host ? { ...one, code, lost: false, offline: false, checking: false, round: one.round + 1 } : one,
      );
    });
    setShown(host);
  }, []);
  const drop = (host: string, next: string | null) => {
    setComputers((was) => was.filter((one) => one.host !== host));
    setShown((was) => (was === host ? next : was));
  };
  const stranger = ({ host, opened }: Computer) => {
    // It was MoonVane's before, and may be again: what the Can't reach screen says to check is what helps.
    if (opened) return change(host, { lost: true, offline: true, checking: false, waiting: 0 });
    drop(host, null);
    Alert.alert("That isn't MoonVane", `Something else answers at ${host}.`);
  };
  const askToRemove = (host: string) =>
    Alert.alert(
      `Remove ${nameOf(host)} from this app?`,
      "It stays paired until you remove this phone in Settings › Phone on that computer.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => drop(host, computers.find((one) => one.host !== host)?.host ?? null),
        },
      ],
    );
  const add = () => setShown(null);

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={["top"]} style={[styles.app, { backgroundColor: useRoles().surface }]}>
        {computers.length > 0 && (
          <Computers computers={computers} shown={shown} onShow={setShown} onHold={askToRemove} onAdd={add} />
        )}
        <View style={styles.app}>
          {computers.map((one) => (
            <Place
              key={one.host}
              computer={one}
              on={one.host === shown}
              onChange={change}
              onStranger={stranger}
              onOther={add}
            />
          ))}
          {shown === null && <Connect onFound={found} />}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

type PlaceProps = {
  computer: Computer;
  on: boolean;
  onChange: (host: string, to: Partial<Computer>) => void;
  onStranger: (computer: Computer) => void;
  onOther: () => void;
};

/** One computer's page. Every one stays loaded, so that the row knows what waits there and yours is as you left it. */
function Place({ computer, on, onChange, onStranger, onOther }: PlaceProps) {
  const { host, lost, checking, round } = computer;
  const reached = useCallback(() => onChange(host, { lost: false, offline: false, checking: false }), [host, onChange]);
  const back = useCallback(() => onChange(host, { checking: false }), [host, onChange]);
  return (
    // Seen through rather than taken away: iOS may stop a web page that isn't on the screen.
    <View
      style={[StyleSheet.absoluteFill, !on && styles.behind]}
      pointerEvents={on ? "auto" : "none"}
      accessibilityElementsHidden={!on}
    >
      {lost ? (
        <Lost host={host} onReached={reached} onOther={onOther} />
      ) : (
        <>
          <Page
            key={round}
            at={computer}
            on={on && !checking}
            onOpened={() => onChange(host, { opened: true, code: null })}
            onWaiting={(waiting) => onChange(host, { waiting, offline: false, checking: false })}
            onOffline={() => onChange(host, { waiting: 0, offline: true })}
            onChecks={() => onChange(host, { checking: true })}
            onTailscale={openTailscale}
            onLost={() => onChange(host, { lost: true, offline: true, checking: false, waiting: 0 })}
            onStranger={() => onStranger(computer)}
          />
          {checking && (
            <View style={StyleSheet.absoluteFill}>
              <Lost host={host} onReached={reached} onOther={onOther} onBack={back} />
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ app: { flex: 1 }, behind: { opacity: 0 } });
