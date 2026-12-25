import { redirect } from "next/navigation";
import { listRootCategories } from "@/lib/read";
import { shopContext } from "@/lib/shop-context";

export default async function CustomizePage() {
  await shopContext();
  const custom = listRootCategories().find((category) => category.slug === "customize-your-stuff" || /customize/i.test(category.name));
  redirect(custom ? `/c/${custom.slug}` : "/categories");
}
