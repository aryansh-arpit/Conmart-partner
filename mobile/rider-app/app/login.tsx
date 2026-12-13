import { colors } from "@conmart/shared";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { api } from "@/src/api";
import { useRider } from "@/src/session";
import { Button, Field, Loading, Muted, Screen, errorText } from "@/src/ui";

export default function LoginScreen() {
  const { rider, ready, setRider, fallback } = useRider();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [secret, setSecret] = useState("");
  const [useOtp, setUseOtp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return <Loading />;
  if (rider) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const session = await api.riderLogin({
        phone,
        pin: useOtp ? undefined : secret,
        otp: useOtp ? secret : undefined,
      });
      setRider(session.rider);
      setHint(session.message);
      router.replace("/");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Rider login</Text>
      <Muted>Phone plus a 4-digit PIN, or a 6-digit OTP. The token is kept in secure storage on this phone.</Muted>
      {fallback ? <Muted>Rider login is not live yet. Any PIN of the right length continues on this phone.</Muted> : null}
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile" />
      <Field label={useOtp ? "6-digit code" : "4-digit PIN"} value={secret} onChangeText={setSecret} keyboardType="number-pad" maxLength={useOtp ? 6 : 4} secure />
      <Pressable onPress={() => { setUseOtp((value) => !value); setSecret(""); }}>
        <Text style={{ color: colors.teal, fontWeight: "700" }}>{useOtp ? "Use PIN instead" : "Use OTP instead"}</Text>
      </Pressable>
      {hint ? <Muted>{hint}</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Signing in…" : "Start shift"} onPress={() => void submit()} disabled={busy} />
    </Screen>
  );
}
