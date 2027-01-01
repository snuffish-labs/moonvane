import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LATTE, MOCHA, SPACE, TYPE } from "./look";

export const useRoles = () => (useColorScheme() === "light" ? LATTE : MOCHA);

/** A page of the app's own, under the row of computers: what it says, over its buttons at the bottom. */
export function Screen({ children, buttons }: { children: ReactNode; buttons: ReactNode }) {
  const roles = useRoles();
  return (
    <SafeAreaView edges={["left", "right", "bottom"]} style={[styles.screen, { backgroundColor: roles.surface }]}>
      <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.body}>
        {children}
      </ScrollView>
      <View style={[styles.foot, { borderTopColor: roles.line }]}>{buttons}</View>
    </SafeAreaView>
  );
}

export function Title({ text }: { text: string }) {
  return (
    <Text accessibilityRole="header" style={[TYPE.title, { color: useRoles().fg }]}>
      {text}
    </Text>
  );
}

export type Step = { name: string; line: string; link?: { label: string; spoken: string; onPress: () => void } };

/** What to do, in order. */
export function Steps({ steps }: { steps: Step[] }) {
  const roles = useRoles();
  return (
    <View style={[styles.rows, { borderColor: roles.line, backgroundColor: roles["surface-raised"] }]}>
      {steps.map(({ name, line, link }, i) => (
        <View key={name} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: roles.line }]}>
          <View accessibilityElementsHidden style={[styles.circle, { borderColor: roles["line-control"] }]}>
            {/* The circle keeps its size, so its number does too. */}
            <Text allowFontScaling={false} style={[styles.number, { color: roles.fg }]}>
              {i + 1}
            </Text>
          </View>
          <View accessible accessibilityLabel={`${i + 1}. ${name}. ${line}`} style={styles.text}>
            <Text style={[TYPE.name, { color: roles.fg }]}>{name}</Text>
            <Text style={[TYPE.line, { color: roles["fg-2"] }]}>{line}</Text>
          </View>
          {link && (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={link.spoken}
              onPress={link.onPress}
              hitSlop={SPACE[2]}
              style={styles.link}
            >
              <Text style={[TYPE.name, { color: roles.accent }]}>{link.label}</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}

type ButtonProps = { label: string; primary?: boolean; disabled?: boolean; onPress: () => void };

export function Button({ label, primary = false, disabled = false, onPress }: ButtonProps) {
  const roles = useRoles();
  const ground = (pressed: boolean) => {
    if (!primary) return pressed ? roles["surface-high"] : "transparent";
    if (disabled) return roles["primary-disabled"];
    return pressed ? roles["primary-active"] : roles.primary;
  };
  const words = primary ? roles["on-primary"] : roles.fg;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: ground(pressed), borderColor: primary ? "transparent" : roles["line-control"] },
      ]}
    >
      <Text style={[TYPE.name, styles.label, { color: disabled ? roles["fg-disabled"] : words }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { gap: SPACE[3], paddingTop: SPACE[2], paddingHorizontal: SPACE[4], paddingBottom: SPACE[4] },
  foot: {
    flexDirection: "row",
    gap: SPACE[3],
    paddingVertical: SPACE[3],
    paddingHorizontal: SPACE[4],
    borderTopWidth: 1,
  },
  rows: { borderWidth: 1, borderRadius: 10 },
  row: { flexDirection: "row", gap: SPACE[3], padding: SPACE[3] },
  circle: {
    width: 22,
    height: 22,
    marginTop: 1,
    borderWidth: 1.5,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { fontFamily: "Figtree-SemiBold", fontSize: 12, lineHeight: 16 },
  text: { flex: 1 },
  link: { alignSelf: "center", justifyContent: "center", minHeight: 36, paddingHorizontal: SPACE[1] },
  button: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACE[2],
    borderWidth: 1,
    borderRadius: 4,
  },
  label: { textAlign: "center" },
});
