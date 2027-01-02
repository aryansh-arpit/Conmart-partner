import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Button, Card, Field, Muted, Screen, errorText } from "@/src/ui";

export default function LoginScreen() {
  const { customer, refreshCustomer, signOut } = useSession();
  const router = useRouter();
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [otp, setOtp] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const challenge = await api.requestOtp(phone);
      setSent(challenge.ok);
      setHint(
        challenge.devCode
          ? `Dev code ${challenge.devCode}. SMS stays off unless the server enables it.`
          : api.usingFallback()
            ? "Login API is not deployed yet. Enter any 6-digit code on this phone."
            : "If SMS is enabled, the code is on its way. Otherwise the server returns no code.",
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError(null);
    try {
      await api.verifyOtp(phone, otp);
      await refreshCustomer();
      router.back();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (customer) {
    return (
      <Screen>
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Signed in</Text>
          <Muted>{customer.phone}</Muted>
          <Button
            label="Log out"
            tone="ghost"
            onPress={() => {
              void signOut();
            }}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Login with OTP</Text>
      <Muted>Use the mobile number you want orders saved against. No password is stored in the app.</Muted>
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="10-digit mobile" maxLength={10} />
      <Button label={busy && !sent ? "Sending…" : "Send code"} onPress={() => void send()} disabled={busy} />
      {sent ? (
        <>
          {hint ? <Muted>{hint}</Muted> : null}
          <Field label="6-digit code" value={otp} onChangeText={setOtp} keyboardType="number-pad" maxLength={6} />
          <Button label={busy ? "Checking…" : "Verify and continue"} tone="teal" onPress={() => void verify()} disabled={busy} />
        </>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
    </Screen>
  );
}
