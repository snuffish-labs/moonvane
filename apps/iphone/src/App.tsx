import { CameraView, useCameraPermissions } from "expo-camera";
import { useState } from "react";
import { Button, StyleSheet, Text, TextInput, View } from "react-native";
import { readAddress, type Scanned } from "./address";
import { keepHost, keptHost } from "./kept-host";
import { Page } from "./Page";

/** The first try: these screens are plain on purpose, until Snuffish has picked how they look. */
export function App() {
  const [at, setAt] = useState<Scanned | null>(() => {
    const host = keptHost();
    return host === null ? null : { host, code: null };
  });
  const [lost, setLost] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [allowed, ask] = useCameraPermissions();
  const open = (text: string) => {
    const read = readAddress(text);
    if (!read) return;
    keepHost(read.host);
    setAt(read);
  };
  if (at && lost === null) return <Page at={at} onLost={setLost} />;
  if (at) {
    return (
      <View style={styles.middle}>
        <Text>Can't reach {at.host}</Text>
        <Text>{lost}</Text>
        <Button title="Try again" onPress={() => setLost(null)} />
        <Button
          title="Another computer"
          onPress={() => {
            setLost(null);
            setAt(null);
          }}
        />
      </View>
    );
  }
  return (
    <View style={styles.middle}>
      {allowed?.granted ? (
        <CameraView
          style={styles.camera}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => open(data)}
        />
      ) : (
        <Button title="Scan the code in Settings › Phone" onPress={() => void ask()} />
      )}
      <TextInput
        style={styles.field}
        placeholder="studio-mac.example.ts.net"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={() => open(typed)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: "white" },
  camera: { width: 280, height: 280 },
  field: { width: 280, height: 44, borderWidth: 1, borderColor: "gray", paddingHorizontal: 12 },
});
