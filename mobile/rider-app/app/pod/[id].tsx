import type { RiderOrder } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { api } from "@/src/api";
import { Button, Card, Field, Loading, Muted, Screen, errorText, param } from "@/src/ui";

export default function PodScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = param(params.id);
  const router = useRouter();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [order, setOrder] = useState<RiderOrder | null>(null);
  const [otp, setOtp] = useState("");
  const [recipient, setRecipient] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void api
      .getRiderOrder(id)
      .then((next) => {
        if (active) setOrder(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause));
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function capture() {
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        setError("Camera permission is required for proof of delivery.");
        return;
      }
    }
    const picture = await cameraRef.current?.takePictureAsync({ quality: 0.5 });
    if (picture && typeof picture.uri === "string") setPhoto(picture.uri);
  }

  async function pickLibrary() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.6 });
    if (!result.canceled && result.assets[0]) setPhoto(result.assets[0].uri);
  }

  async function submit() {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitPod(order.id, { otp, recipientName: recipient, photoUri: photo });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.replace({ pathname: "/order/[id]", params: { id: order.id } });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!order && !error) return <Loading />;

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Proof of delivery</Text>
      <Muted>Ask for the 4-digit code, the recipient's name, and a photo at the door.</Muted>
      {order?.practiceOtpHint ? (
        <Card>
          <Muted>The delivery API is not live yet. Practice code {order.practiceOtpHint}. The customer tracking screen shows the same code.</Muted>
        </Card>
      ) : null}
      <Field label="Delivery code" value={otp} onChangeText={setOtp} keyboardType="number-pad" maxLength={4} />
      <Field label="Recipient name" value={recipient} onChangeText={setRecipient} placeholder="Who received the material?" />
      {permission?.granted ? (
        <CameraView ref={cameraRef} style={{ height: 220, borderRadius: 14, overflow: "hidden" }} facing="back" />
      ) : (
        <Card>
          <Muted>Camera preview starts after you allow camera access.</Muted>
          <Button label="Allow camera" tone="teal" onPress={() => void requestPermission()} />
        </Card>
      )}
      <Button label="Take photo" tone="teal" onPress={() => void capture()} />
      <Button label="Choose from library" tone="ghost" onPress={() => void pickLibrary()} />
      {photo ? (
        <View style={{ gap: 6 }}>
          <Image source={{ uri: photo }} style={{ width: "100%", height: 180, borderRadius: 14 }} />
          <Muted>Photo attached.</Muted>
        </View>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Saving…" : "Complete delivery"} disabled={busy} onPress={() => void submit()} />
    </Screen>
  );
}
