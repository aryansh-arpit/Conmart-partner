import { Tx } from "@/components/language";
import { hasStructuredDetails, parseDetails } from "@/lib/pdp-details";
import { sanitizeProductHtml } from "@/lib/sanitize-product-html";

export function PdpDetails({ detailsHtml, fallbackLabel }: { detailsHtml: string; fallbackLabel: string }) {
  const safeHtml = sanitizeProductHtml(detailsHtml);
  const parsed = parseDetails(safeHtml);
  if (!hasStructuredDetails(parsed)) {
    return (
      <details open className="mt-4 rounded-[14px] border border-line bg-white p-3" data-pdp-details="fallback">
        <summary className="cursor-pointer font-semibold">{fallbackLabel}</summary>
        <div className="prose-details mt-2 text-sm" dangerouslySetInnerHTML={{ __html: safeHtml }} />
      </details>
    );
  }
  const highlights = parsed.specs.slice(0, 6);
  return (
    <div className="mt-4 space-y-4" data-pdp-details="structured">
      {highlights.length ? (
        <section data-pdp-highlights>
          <h2 className="text-sm font-semibold"><Tx k="pdp_highlights" /></h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {highlights.map((row) => (
              <li key={row.label} className="rounded-full border border-line bg-white px-3 py-1 text-[12.5px]">
                <span className="font-semibold">{row.label}:</span> {row.value}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {parsed.specs.length ? (
        <section data-pdp-specs>
          <h2 className="text-sm font-semibold"><Tx k="pdp_specs" /></h2>
          <table className="mt-2 w-full overflow-hidden rounded-[12px] border border-line text-sm">
            <tbody>
              {parsed.specs.map((row, index) => (
                <tr key={row.label} className={index % 2 ? "bg-[#f7f8f6]" : "bg-white"}>
                  <th className="w-[42%] px-3 py-2 text-left font-semibold">{row.label}</th>
                  <td className="px-3 py-2">{row.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {parsed.features.length ? (
        <section data-pdp-features>
          <h2 className="text-sm font-semibold"><Tx k="pdp_features" /></h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {parsed.features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {parsed.intro || parsed.rest ? (
        <section>
          <h2 className="text-sm font-semibold"><Tx k="pdp_description" /></h2>
          {parsed.intro ? <p className="mt-2 text-sm leading-6">{parsed.intro}</p> : null}
          {parsed.rest ? <div className="prose-details mt-2 text-sm" dangerouslySetInnerHTML={{ __html: sanitizeProductHtml(parsed.rest) }} /> : null}
        </section>
      ) : null}
    </div>
  );
}
