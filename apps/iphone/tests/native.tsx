// Stand-ins for what only an iPhone has, drawn as web elements: React Native, the web view, the scanner and the disk.
import type { ReactNode } from "react";
import { vi } from "vitest";

type Kids = { children?: ReactNode };
const box = ({ children }: Kids) => <div>{children}</div>;
export const View = box;
export const ScrollView = box;
export const SafeAreaView = box;
export const SafeAreaProvider = box;
export const Image = () => null;
export const Text = ({ children }: Kids) => <span>{children}</span>;
type PressableProps = Kids & { onPress: () => void; disabled?: boolean };
export const Pressable = ({ children, onPress, disabled }: PressableProps) => (
  <button type="button" disabled={disabled} onClick={onPress}>
    {children}
  </button>
);
export const StyleSheet = { create: (styles: unknown) => styles };
export const useColorScheme = () => "dark";

type Pressed = { text: string; onPress?: (typed?: string) => void };
export const Alert = {
  alert: vi.fn<(title: string, text: string, buttons?: Pressed[]) => void>(),
  prompt: vi.fn<(title: string, text: string, buttons: Pressed[]) => void>(),
};
export const Linking = {
  openURL: vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined),
  openSettings: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
};

const states = new Set<(state: string) => void>();
export const AppState = {
  addEventListener: (_: "change", listener: (state: string) => void) => {
    states.add(listener);
    return { remove: () => states.delete(listener) };
  },
};
/** The person comes back to the app. */
export const comeBack = () => {
  for (const listener of states) listener("active");
};

type WebViewProps = {
  source: { uri: string };
  onLoadStart: () => void;
  onLoadProgress: (event: { nativeEvent: { progress: number } }) => void;
  onLoad: (event: { nativeEvent: { title: string } }) => void;
  onError: () => void;
};
/** The web view on the screen, whose events the test sends itself. */
export const web: { shown: WebViewProps | null } = { shown: null };
export const WebView = (props: WebViewProps) => {
  web.shown = props;
  return <main>{props.source.uri}</main>;
};

const scans = new Set<(scan: { data: string }) => void>();
export const Camera = { requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })) };
export const CameraView = {
  launchScanner: vi.fn(async () => undefined),
  dismissScanner: vi.fn(async () => undefined),
  onModernBarcodeScanned: (listener: (scan: { data: string }) => void) => {
    scans.add(listener);
    return { remove: () => scans.delete(listener) };
  },
};
/** The scanner sees a code. */
export const see = (data: string) => {
  for (const listener of scans) listener({ data });
};

/** What the app wrote to its one file. */
export const disk: { text: string | null } = { text: null };
export const Paths = { document: "" };
export class File {
  get exists() {
    return disk.text !== null;
  }
  textSync = () => disk.text ?? "";
  writeSync = (text: string) => {
    disk.text = text;
  };
}
