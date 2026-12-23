import { connection } from "next/server";
import { cartId, currentCustomer, readCheckoutLang, readPin } from "./auth";
import { bootstrap } from "./bootstrap";
import { cartCount, cartLines, listRootCategories, lookupPin, lucknowId } from "./read";
import { allSettings } from "./settings";

export async function shopContext() {
  await connection();
  bootstrap();
  const lang = await readCheckoutLang();
  const pinRaw = await readPin();
  const pin = pinRaw ? lookupPin(pinRaw) : null;
  const cityId = pin?.status === "ok" ? pin.cityId : lucknowId();
  const id = await cartId();
  const [customer, settings] = [await currentCustomer(), allSettings()];
  return {
    lang,
    pin,
    cityId,
    customer,
    settings,
    count: cartCount(id),
    cartId: id,
    categories: listRootCategories(),
    lines: id ? cartLines(id, cityId) : [],
  };
}
