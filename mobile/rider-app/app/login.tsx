import { colors } from "@conmart/shared";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { api } from "@/src/api";
import { useRider } from "@/src/session";
import { Button, Field, Loading, Muted, Screen, errorText } from "@/src/ui";

export default function LoginScreen() {
  const { rider, ready, setRider } = useRider();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return <Loading />;
  if (rider) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const session = await api.riderLogin({ phone, pin });
      setRider(session.rider);
      router.replace("/");
    } catch (cause) {
      setError(errorText(cause));
      if (api.usingFallback()) setHint("Rider login is not deployed yet. Any 4-digit PIN continues on this phone.");
    } finally {
      setBusy(false);
    }
  }

  async function sendOtp() {
    setError(null);
    try {
      const result = await api.riderRequestOtp(phone);
      setHint(result.devCode ? `Dev code ${result.devCode}` : "If rider OTP is enabled on the server, the code was issued. Sign in still uses the PIN field.");
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Rider login</Text>
      <Muted>Phone and the 4 to 8 digit PIN from dispatch. The bearer token stays in secure storage on this phone.</Muted>
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={10} placeholder="10-digit mobile" />
      <Field label="PIN" value={pin} onChangeText={setPin} keyboardType="number-pad" maxLength={8} secure />
      <Pressable onPress={() => void sendOtp()}>
        <Text style={{ color: colors.teal, fontWeight: "700" }}>Request a dev OTP instead</Text>
      </Pressable>
      {hint ? <Muted>{hint}</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Signing in…" : "Start shift"} onPress={() => void submit()} disabled={busy} />
    </Screen>
  );
}
