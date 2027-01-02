import { colors, radii } from "@conmart/shared";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Button({ label, onPress, disabled = false, tone = "coral" }: { label: string; onPress: () => void; disabled?: boolean; tone?: "coral" | "teal" | "ghost" }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, tone === "teal" ? styles.teal : null, tone === "ghost" ? styles.ghost : null, disabled ? styles.disabled : null]}>
      <Text style={[styles.buttonText, tone === "ghost" ? styles.ghostText : null]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  maxLength,
  secure = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad" | "phone-pad";
  maxLength?: number;
  secure?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.steel}
        keyboardType={keyboardType}
        maxLength={maxLength}
        secureTextEntry={secure}
        style={styles.input}
      />
    </View>
  );
}

export function Badge({ label, tone = "teal" }: { label: string; tone?: "teal" | "coral" | "steel" }) {
  return (
    <View style={[styles.badge, tone === "coral" ? styles.badgeCoral : null, tone === "steel" ? styles.badgeSteel : null]}>
      <Text style={[styles.badgeText, tone === "coral" ? { color: colors.coralDark } : null, tone === "steel" ? { color: colors.steel } : null]}>{label}</Text>
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Loading() {
  return (
    <View style={{ padding: 32, alignItems: "center" }}>
      <ActivityIndicator color={colors.teal} />
    </View>
  );
}

export function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Something went wrong. Try again.";
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: colors.card, borderRadius: radii.card, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 8 },
  label: { color: colors.ink, fontWeight: "700", fontSize: 13 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: radii.control, paddingHorizontal: 12, backgroundColor: colors.white, color: colors.ink, fontSize: 16 },
  button: { minHeight: 48, borderRadius: radii.control, backgroundColor: colors.coral, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  teal: { backgroundColor: colors.teal },
  ghost: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  disabled: { opacity: 0.45 },
  buttonText: { color: colors.white, fontWeight: "800", fontSize: 16 },
  ghostText: { color: colors.ink },
  badge: { alignSelf: "flex-start", backgroundColor: colors.mint, borderRadius: radii.chip, paddingHorizontal: 10, paddingVertical: 4 },
  badgeCoral: { backgroundColor: colors.soft },
  badgeSteel: { backgroundColor: colors.background },
  badgeText: { color: colors.teal, fontWeight: "700", fontSize: 12 },
  muted: { color: colors.steel, fontSize: 13, lineHeight: 18 },
});
