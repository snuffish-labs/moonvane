// Stand-ins for what only an iPhone has, drawn as web elements: React Native, the web view, the scanner and the disk.
import { type ReactNode, type Ref, useImperativeHandle } from "react";
import { vi } from "vitest";

type Kids = { children?: ReactNode };
const box = ({ children }: Kids) => <div>{children}</div>;
type ViewProps = Kids & { accessibilityElementsHidden?: boolean };
export const View = ({ children, accessibilityElementsHidden }: ViewProps) => (
  <div aria-hidden={accessibilityElementsHidden}>{children}</div>
);
export const ScrollView = box;
export const SafeAreaView = box;
export const SafeAreaProvider = box;
export const Image = () => null;
export const Text = ({ children }: Kids) => <span>{children}</span>;
type PressableProps = Kids & {
  accessibilityRole: string;
  accessibilityLabel?: string;
  accessibilityState?: { selected: boolean };
  onPress: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
};
/** A long press is the right-click here. */
export const Pressable = (props: PressableProps) => (
  // biome-ignore lint/a11y/useAriaPropsSupportedByRole: its role comes with the props, and only a tab is selected.
  <button
    type="button"
    role={props.accessibilityRole}
    aria-label={props.accessibilityLabel}
    aria-selected={props.accessibilityState?.selected}
    disabled={props.disabled}
    onClick={props.onPress}
    onContextMenu={props.onLongPress}
  >
    {props.children}
  </button>
);
export const StyleSheet = { create: (styles: unknown) => styles, absoluteFill: {} };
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
  ref: Ref<{ injectJavaScript: (code: string) => void }>;
  source: { uri: string };
  onLoadStart: () => void;
  onLoadProgress: (event: { nativeEvent: { progress: number } }) => void;
  onLoad: (event: { nativeEvent: { title: string } }) => void;
  onMessage: (event: { nativeEvent: { data: string } }) => void;
  onError: () => void;
  onHttpError: () => void;
};
/** Each computer's web view, by its address without a code; the test sends its events itself. */
export const web = new Map<string, WebViewProps>();
/** The computers whose page was told to run something, each time. */
export const told: string[] = [];
export const WebView = (props: WebViewProps) => {
  const { hostname } = new URL(props.source.uri);
  web.set(hostname, props);
  useImperativeHandle(props.ref, () => ({ injectJavaScript: () => told.push(hostname) }), [hostname]);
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
