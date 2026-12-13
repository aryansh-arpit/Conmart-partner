import { type Category } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Card, Loading, Muted, Screen, errorText } from "@/src/ui";

export default function CategoriesScreen() {
  const { city } = useSession();
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void api
      .listCategories(city.slug)
      .then((next) => {
        if (!active) return;
        setCategories(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [city.slug]);

  return (
    <Screen>
      <Muted>{categories.length || 18} categories for {city.name}. Open one to filter, sort, and page through the list.</Muted>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      {categories.map((category) => (
        <Pressable key={category.slug} onPress={() => router.push({ pathname: "/category/[slug]", params: { slug: category.slug, name: category.name } })}>
          <Card>
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{category.name}</Text>
            <Muted>{category.productCount} products · GST {category.gstRateBps / 100}% included</Muted>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
