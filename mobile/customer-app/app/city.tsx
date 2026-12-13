import { listCities, noticeText, type Serviceability } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSession } from "@/src/session";
import { Badge, Button, Card, Field, Muted, Screen, errorText } from "@/src/ui";

export default function CityScreen() {
  const { city, setCity, pin, checkPin } = useSession();
  const [code, setCode] = useState(pin?.code ?? "");
  const [result, setResult] = useState<Serviceability | null>(pin);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cities = listCities();

  async function onCheck() {
    setBusy(true);
    setError(null);
    try {
      setResult(await checkPin(code));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Muted>Lucknow is open. Other cities stay listed until the city desk switches them on.</Muted>
      {cities.map((item) => {
        const selected = item.slug === city.slug;
        return (
          <Pressable key={item.slug} onPress={() => setCity(item.slug)}>
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ color: colors.ink, fontWeight: "800" }}>{item.name}</Text>
                <Badge label={item.enabled ? "Open" : "Soon"} tone={item.enabled ? "teal" : "steel"} />
              </View>
              <Muted>
                {item.storeTitle} · {item.locality}
              </Muted>
              <Muted>{noticeText(item)}</Muted>
              {selected ? <Badge label="Selected" tone="coral" /> : null}
            </Card>
          </Pressable>
        );
      })}
      <Field label="Pincode" value={code} onChangeText={setCode} placeholder="6-digit pincode" keyboardType="number-pad" maxLength={6} />
      <Button label={busy ? "Checking…" : "Check delivery"} onPress={() => void onCheck()} disabled={busy} />
      {error ? <Muted>{error}</Muted> : null}
      {result ? (
        <Card>
          <Text style={{ color: result.serviceable ? colors.teal : colors.coralDark, fontWeight: "800" }}>{result.message}</Text>
          {result.serviceable && result.etaMinutes != null ? <Muted>ETA aim: {result.timing}. About {result.distanceKm} km from the dark store.</Muted> : null}
          <Muted>{result.notice}</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
