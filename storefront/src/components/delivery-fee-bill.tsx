import { formatInr } from "@/lib/money";
import { t, type UiLang } from "@/lib/i18n";

export function DeliveryFeeBill({
  lang,
  originalPaise,
  waivedPaise,
  reason,
}: {
  lang: UiLang;
  originalPaise: number;
  waivedPaise: number;
  reason: string;
}) {
  const waived = waivedPaise > 0;
  return (
    <div className="space-y-1 text-sm" data-testid="delivery-fee-bill">
      <div className="flex justify-between gap-3">
        <span>{t(lang, "delivery_fee")}</span>
        {waived ? (
          <span className="font-semibold">
            <s className="mr-2 text-steel">{formatInr(originalPaise)}</s>
            {formatInr(0)}
          </span>
        ) : (
          <span className="font-semibold">{formatInr(originalPaise)}</span>
        )}
      </div>
      {waived && reason === "late" ? <p className="text-sm font-medium text-ok">{t(lang, "delivery_fee_waived_late")}</p> : null}
      {waived && reason && reason !== "late" ? <p className="text-sm font-medium text-ok">Delivery fee waived.</p> : null}
    </div>
  );
}
