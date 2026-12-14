import { colors, formatPaise, radii } from "@conmart/shared";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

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

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  maxLength,
  autoCapitalize = "sentences",
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad" | "phone-pad";
  maxLength?: number;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.steel}
        keyboardType={keyboardType}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize}
        multiline={multiline}
        style={[styles.input, multiline ? styles.inputMulti : null]}
      />
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled = false,
  tone = "coral",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "coral" | "teal" | "ghost";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, tone === "teal" ? styles.buttonTeal : null, tone === "ghost" ? styles.buttonGhost : null, disabled ? styles.buttonDisabled : null]}
    >
      <Text style={[styles.buttonText, tone === "ghost" ? styles.buttonTextGhost : null]}>{label}</Text>
    </Pressable>
  );
}

export function Banner({ children, tone = "soft" }: { children: ReactNode; tone?: "soft" | "mint" }) {
  return <View style={[styles.banner, tone === "mint" ? styles.bannerMint : null]}>{children}</View>;
}

export function Badge({ label, tone = "teal" }: { label: string; tone?: "teal" | "coral" | "steel" }) {
  return (
    <View style={[styles.badge, tone === "coral" ? styles.badgeCoral : null, tone === "steel" ? styles.badgeSteel : null]}>
      <Text style={[styles.badgeText, tone === "coral" ? styles.badgeTextCoral : null, tone === "steel" ? styles.badgeTextSteel : null]}>{label}</Text>
    </View>
  );
}

export function Price({ paise, compare }: { paise: number; compare?: number | null }) {
  return (
    <Text style={styles.price}>
      {formatPaise(paise)}
      {compare != null && compare > paise ? <Text style={styles.compare}> {formatPaise(compare)}</Text> : null}
    </Text>
  );
}

/** Product/category image with a neutral placeholder when the URL is missing or fails to load. */
export function ProductImage({ uri, size, height, radius = 10, fit = "contain" }: { uri?: string | null; size?: number; height?: number; radius?: number; fit?: "contain" | "cover" }) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const box = { width: size ?? ("100%" as const), height: height ?? size ?? 64, borderRadius: radius, backgroundColor: colors.mint, overflow: "hidden" as const, alignItems: "center" as const, justifyContent: "center" as const };
  if (!uri || failedUri === uri) {
    return (
      <View style={box}>
        <Text style={{ fontSize: Math.max(18, Math.min(box.height, 120) * 0.4), opacity: 0.5 }}>{"\u{1F9F1}"}</Text>
      </View>
    );
  }
  return (
    <View style={box}>
      <Image source={{ uri }} resizeMode={fit} onError={() => setFailedUri(uri)} style={{ width: "100%", height: "100%" }} />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Loading() {
  return (
    <View style={styles.loading}>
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
  card: {
    backgroundColor: colors.card,
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    gap: 8,
  },
  field: { gap: 6 },
  label: { color: colors.ink, fontWeight: "700", fontSize: 13 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.control,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
    color: colors.ink,
    fontSize: 16,
  },
  inputMulti: { minHeight: 96, paddingTop: 12, textAlignVertical: "top" },
  button: {
    minHeight: 48,
    borderRadius: radii.control,
    backgroundColor: colors.coral,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  buttonTeal: { backgroundColor: colors.teal },
  buttonGhost: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: colors.white, fontWeight: "800", fontSize: 16 },
  buttonTextGhost: { color: colors.ink },
  banner: {
    borderRadius: radii.card,
    borderWidth: 1,
    borderColor: colors.softLine,
    backgroundColor: colors.soft,
    padding: 14,
    gap: 4,
  },
  bannerMint: { backgroundColor: colors.mint, borderColor: "#D3E8E6" },
  badge: { alignSelf: "flex-start", backgroundColor: colors.mint, borderRadius: radii.chip, paddingHorizontal: 10, paddingVertical: 4 },
  badgeCoral: { backgroundColor: colors.soft },
  badgeSteel: { backgroundColor: colors.background },
  badgeText: { color: colors.teal, fontWeight: "700", fontSize: 12 },
  badgeTextCoral: { color: colors.coralDark },
  badgeTextSteel: { color: colors.steel },
  price: { color: colors.ink, fontWeight: "800", fontSize: 16 },
  compare: { color: colors.steel, fontWeight: "500", textDecorationLine: "line-through", fontSize: 13 },
  muted: { color: colors.steel, fontSize: 13, lineHeight: 18 },
  loading: { paddingVertical: 28, alignItems: "center" },
});

export function QtyStepper({ qty, onChange, min = 0 }: { qty: number; onChange: (next: number) => void; min?: number }) {
  const btn = { width: 34, height: 34, alignItems: "center" as const, justifyContent: "center" as const };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.coral, borderRadius: 10, backgroundColor: colors.white }}>
      <Pressable accessibilityLabel="Decrease quantity" onPress={() => onChange(Math.max(min, qty - 1))} style={btn} hitSlop={6}>
        <Text style={{ color: colors.coral, fontSize: 20, fontWeight: "800" }}>−</Text>
      </Pressable>
      <Text style={{ minWidth: 28, textAlign: "center", color: colors.ink, fontWeight: "800", fontSize: 15 }}>{qty}</Text>
      <Pressable accessibilityLabel="Increase quantity" onPress={() => onChange(Math.min(999, qty + 1))} style={btn} hitSlop={6}>
        <Text style={{ color: colors.coral, fontSize: 20, fontWeight: "800" }}>+</Text>
      </Pressable>
    </View>
  );
}
