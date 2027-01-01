import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, Text } from "react-native";
import { nameOf } from "./address";
import { type Asking, keepAsking } from "./keep-asking";
import { SPACE, TYPE } from "./look";
import { Button, Screen, Steps, Title, useRoles } from "./parts";

const APP_STORE = "https://apps.apple.com/app/tailscale/id1470499037";

/** Tailscale itself, or its page in the App Store, which has an Open button too. */
export const openTailscale = () => {
  Linking.openURL("tailscale://").catch(() => Linking.openURL(APP_STORE));
};

/** The computer doesn't answer: what to check, while the app asks it again by itself. */
export function Lost({
  host,
  onReached,
  onOther,
  onBack,
}: {
  host: string;
  onReached: () => void;
  onOther: () => void;
  /** Returns to the dimmed list when opened from mid-session 3 checks. */
  onBack?: () => void;
}) {
  const roles = useRoles();
  const asking = useRef<Asking>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const mine = keepAsking(host, onReached);
    asking.current = mine;
    // Back from Tailscale, or from the Home Screen.
    const back = AppState.addEventListener("change", (state) => {
      if (state === "active") void mine.now();
    });
    return () => {
      back.remove();
      mine.stop();
    };
  }, [host, onReached]);

  const tryAgain = async () => {
    setBusy(true);
    await asking.current?.now();
    setBusy(false);
  };

  return (
    <Screen
      buttons={
        <>
          <Button label="Another computer" onPress={onOther} />
          <Button label="Try again" primary disabled={busy} onPress={() => void tryAgain()} />
        </>
      }
    >
      <Title text={`Can't reach ${nameOf(host)}`} />
      <Text style={[TYPE.line, { color: roles["fg-2"] }]}>Check these in order. It tries again by itself.</Text>
      <Steps
        steps={[
          {
            name: "Tailscale on this phone",
            line: "Turn it on if it's off.",
            link: { label: "Open", spoken: "Open Tailscale", onPress: openTailscale },
          },
          { name: "Your computer is awake", line: "A closed lid puts it to sleep." },
          { name: "MoonVane is open on it", line: "Answer from your phone must be on." },
        ]}
      />
      {onBack && (
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
          <Text style={[TYPE.name, { color: roles.accent }]}>Back to list</Text>
        </Pressable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { alignSelf: "center", minHeight: 36, justifyContent: "center", paddingHorizontal: SPACE[2] },
});
