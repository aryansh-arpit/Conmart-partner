import { otpDevMode } from "@/lib/auth";
import { OtpForm } from "@/components/otp-form";
import { t } from "@/lib/i18n";
import { shopContext } from "@/lib/shop-context";

export default async function LoginPage() {
  const shop = await shopContext();
  return (
    <div className="mx-auto max-w-md space-y-3">
      <h1 className="display text-4xl">{t(shop.lang, "login_title")}</h1>
      <OtpForm dev={otpDevMode()} />
    </div>
  );
}
