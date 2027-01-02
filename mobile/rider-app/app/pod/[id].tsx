import type { RiderJob } from "@conmart/shared";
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
  const id = Number(param(params.id));
  const router = useRouter();
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [order, setOrder] = useState<RiderJob | null>(null);
  const [otp, setOtp] = useState("");
  const [recipient, setRecipient] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(id) || id <= 0) return;
    let active = true;
    void api
      .riderOrder(id)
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
    const picture = await cameraRef.current?.takePictureAsync({ quality: 0.5, base64: true });
    if (picture && typeof picture.uri === "string") {
      setPhoto(picture.uri);
      setPhotoBase64(picture.base64 ?? null);
    }
  }

  async function pickLibrary() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.6, base64: true });
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset) {
      setPhoto(asset.uri);
      setPhotoBase64(asset.base64 ?? null);
    }
  }

  async function submit() {
    if (!order) return;
    if (!photoBase64) {
      setError("Take or choose a photo before completing delivery.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitPod(order.id, {
        otp,
        recipient,
        note,
        photoBase64,
        contentType: "image/jpeg",
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.replace({ pathname: "/order/[id]", params: { id: String(order.id) } });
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
      <Muted>The API accepts JSON with the 4-digit OTP, recipient name, an optional note, and photoBase64.</Muted>
      {order?.practiceOtpHint ? (
        <Card>
          <Muted>The delivery API is not live yet. Practice code {order.practiceOtpHint}.</Muted>
        </Card>
      ) : null}
      <Field label="Delivery code" value={otp} onChangeText={setOtp} keyboardType="number-pad" maxLength={4} />
      <Field label="Recipient" value={recipient} onChangeText={setRecipient} placeholder="Who received the material?" />
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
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
          <Muted>{photoBase64 ? "Photo ready to upload." : "That photo has no base64 data. Take it again."}</Muted>
        </View>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Saving…" : "Complete delivery"} disabled={busy} onPress={() => void submit()} />
    </Screen>
  );
}
