import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { nameOf } from "./address";
import { SPACE, TYPE } from "./look";
import { useRoles } from "./parts";

type Props = {
  computers: { host: string; waiting: number; offline: boolean }[];
  /** Null while another one is being connected. */
  shown: string | null;
  onShow: (host: string) => void;
  onHold: (host: string) => void;
  onAdd: () => void;
};

/** Boards IA-computers and IA-computers-mid-lost: the row over every page, with what waits on each computer. */
export function Computers({ computers, shown, onShow, onHold, onAdd }: Props) {
  const roles = useRoles();
  const edge = (on: boolean) => ({ borderBottomColor: on ? roles.accent : "transparent" });
  return (
    <View style={[styles.row, { borderBottomColor: roles.line }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {computers.map(({ host, waiting, offline }) => {
          const on = host === shown;
          const name = nameOf(host);
          const label =
            waiting > 0
              ? `${name}, ${waiting} ${waiting === 1 ? "needs" : "need"} you`
              : offline
                ? `${name}, can't reach`
                : name;
          return (
            <Pressable
              key={host}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label}
              onPress={() => onShow(host)}
              onLongPress={() => onHold(host)}
              style={[styles.tab, edge(on)]}
            >
              <Text style={[TYPE.name, { color: on ? roles.fg : roles["fg-2"] }]}>{name}</Text>
              {waiting > 0 ? (
                <View style={[styles.count, { backgroundColor: roles["waiting-surface"] }]}>
                  <Text style={[TYPE.count, { color: roles.waiting }]}>{waiting}</Text>
                </View>
              ) : (
                offline && (
                  <View accessibilityElementsHidden style={[styles.offline, { backgroundColor: roles.error }]} />
                )
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Connect another computer"
        onPress={onAdd}
        hitSlop={SPACE[3]}
        style={[styles.tab, styles.add, edge(shown === null)]}
      >
        <View style={[styles.across, { backgroundColor: roles.accent }]} />
        <View style={[styles.down, { backgroundColor: roles.accent }]} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: SPACE[4],
    marginHorizontal: SPACE[4],
    marginBottom: SPACE[1],
    borderBottomWidth: 1,
  },
  tabs: { gap: SPACE[4] },
  tab: { flexDirection: "row", alignItems: "center", gap: SPACE[1], minHeight: 48, borderBottomWidth: 2 },
  count: { minWidth: 20, alignItems: "center", paddingHorizontal: SPACE[1], borderRadius: 999 },
  offline: { width: 8, height: 8, borderRadius: 4, marginLeft: 2 },
  add: { width: 16, justifyContent: "center" },
  across: { position: "absolute", width: 14, height: 2 },
  down: { position: "absolute", width: 2, height: 14 },
});
