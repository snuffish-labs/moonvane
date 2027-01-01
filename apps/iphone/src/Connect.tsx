import { Camera, CameraView } from "expo-camera";
import { useEffect, useRef } from "react";
import { Alert, Image, Linking, useColorScheme } from "react-native";
import markLatte from "../assets/mark-latte.png";
import markMocha from "../assets/mark-mocha.png";
import { readAddress, type Scanned } from "./address";
import { Button, Screen, Steps, Title } from "./parts";

const STEPS = [
  { name: "Turn on Tailscale", line: "On this phone, with your own account." },
  { name: "Open MoonVane on your computer", line: "Settings › Phone, then Pair a phone." },
  { name: "Scan the code it shows", line: "It works once, for two minutes." },
];

/** The first screen: finds the computer by its code, with iOS's own scanner, or by its address. */
export function Connect({ onFound }: { onFound: (at: Scanned) => void }) {
  const scanning = useRef(false);
  const light = useColorScheme() === "light";

  useEffect(() => {
    const scans = CameraView.onModernBarcodeScanned(({ data }) => {
      // iOS reports the code again for as long as it is in the picture.
      if (!scanning.current) return;
      scanning.current = false;
      const at = readAddress(data);
      if (at) {
        CameraView.dismissScanner().catch(failed);
        onFound(at);
        return;
      }
      // iOS drops an alert shown while the scanner sheet is still going away.
      void CameraView.dismissScanner()
        .catch(failed)
        .then(() => Alert.alert("That isn't MoonVane's code", "Scan the one in Settings › Phone on your computer."));
    });
    return () => scans.remove();
  }, [onFound]);

  const scan = async () => {
    const { granted } = await Camera.requestCameraPermissionsAsync();
    if (!granted) {
      Alert.alert("MoonVane can't use the camera", "Allow it in the iPhone's Settings, or type the address.", [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    scanning.current = true;
    await CameraView.launchScanner({ barcodeTypes: ["qr"] });
  };

  const type = (title: string) =>
    Alert.prompt(
      title,
      "It is in Settings › Phone on your computer, and ends in .ts.net.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Open",
          onPress: (text?: string) => {
            const at = readAddress(text ?? "");
            if (at) onFound(at);
            else type("That isn't MoonVane's address");
          },
        },
      ],
      "plain-text",
      "",
      "url",
    );

  return (
    <Screen
      buttons={
        <>
          <Button label="Type it" onPress={() => type("Your computer's address")} />
          <Button label="Scan the code" primary onPress={() => scan().catch(failed)} />
        </>
      }
    >
      <Image accessible={false} source={light ? markLatte : markMocha} style={{ width: 56, height: 56 }} />
      <Title text="Connect to MoonVane" />
      <Steps steps={STEPS} />
    </Screen>
  );
}

const failed = (err: unknown) => Alert.alert("The scanner didn't open", String(err));
