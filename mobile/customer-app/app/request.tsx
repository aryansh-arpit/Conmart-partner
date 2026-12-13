import { colors } from "@conmart/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Button, Card, Field, Muted, Screen, errorText, param } from "@/src/ui";

export default function RequestScreen() {
  const params = useLocalSearchParams<{ item?: string }>();
  const { city, customer } = useSession();
  const [item, setItem] = useState(param(params.item));
  const [size, setSize] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const created = await api.createCustomRequest({
        citySlug: city.slug,
        phone,
        item,
        size,
        quantity,
        notes,
      });
      setDone(created.id);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Screen>
        <Card>
          <Text style={{ color: colors.teal, fontWeight: "800", fontSize: 18 }}>Quote request {done}</Text>
          <Muted>The city desk will price {item || "this item"} for {city.name}. This did not place an order.</Muted>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Custom product request</Text>
      <Muted>Size, quantity, and a note. {city.name} prices it before anything is ordered.</Muted>
      <Field label="What do you need?" value={item} onChangeText={setItem} placeholder="Chaukhat, loft, odd tile size…" />
      <Field label="Size" value={size} onChangeText={setSize} placeholder="7 ft x 3 ft, 12 mm, 600x600…" />
      <Field label="Quantity" value={quantity} onChangeText={setQuantity} placeholder="2 pieces, 40 bags…" />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={10} />
      <Field label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Site access, colour, brand preference" />
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Sending…" : "Request quote"} onPress={() => void submit()} disabled={busy} />
    </Screen>
  );
}
