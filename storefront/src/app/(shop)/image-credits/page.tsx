import type { Metadata } from "next";
import { IMAGE_CREDITS, LICENCE_URLS, WIKIMEDIA_COMMONS_URL, commonsFileLabel, type ImageCredit } from "@/lib/image-credits";
import { canonicalUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Image credits",
  description: "Attribution for category photos from Wikimedia Commons used on Conmart.",
  alternates: { canonical: canonicalUrl("/image-credits") },
};

const linkClass = "font-semibold text-navy underline decoration-navy/30 underline-offset-2 break-words [overflow-wrap:anywhere]";

function PhotoLink({ filePage }: { filePage: string }) {
  return (
    <a href={filePage} className={linkClass} target="_blank" rel="noreferrer">
      {commonsFileLabel(filePage)}
    </a>
  );
}

function LicenceLink({ licence }: { licence: ImageCredit["licence"] }) {
  return (
    <a href={LICENCE_URLS[licence]} className={linkClass} target="_blank" rel="noreferrer">
      {licence}
    </a>
  );
}

export default function ImageCreditsPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-4 py-2">
      <h1 className="display text-4xl text-navy">Image credits</h1>
      <p className="text-sm leading-6">
        Some category photos come from <a href={WIKIMEDIA_COMMONS_URL} className={linkClass} target="_blank" rel="noreferrer">Wikimedia Commons</a> under Creative Commons Attribution licences. The authors are credited below. The photos were cropped, resized to 600x600 and converted to WebP.
      </p>
      <ul className="space-y-3 md:hidden">
        {IMAGE_CREDITS.map((row) => (
          <li key={row.filePage} className="space-y-1 rounded-[14px] border border-line bg-white p-3 text-sm leading-6">
            <p className="font-semibold">{row.usedFor}</p>
            <p><span className="text-steel">Photo: </span><PhotoLink filePage={row.filePage} /></p>
            <p><span className="text-steel">Author: </span>{row.author}</p>
            <p><span className="text-steel">Licence: </span><LicenceLink licence={row.licence} /></p>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-[14px] border border-line bg-white md:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Category photo credits</caption>
          <thead className="border-b border-line text-xs font-semibold uppercase tracking-wide text-steel">
            <tr>
              <th scope="col" className="px-3 py-2">Used for</th>
              <th scope="col" className="px-3 py-2">Photo</th>
              <th scope="col" className="px-3 py-2">Author</th>
              <th scope="col" className="px-3 py-2">Licence</th>
            </tr>
          </thead>
          <tbody>
            {IMAGE_CREDITS.map((row) => (
              <tr key={row.filePage} className="border-t border-line align-top">
                <th scope="row" className="px-3 py-3 text-left font-semibold leading-6">{row.usedFor}</th>
                <td className="px-3 py-3 leading-6"><PhotoLink filePage={row.filePage} /></td>
                <td className="px-3 py-3 leading-6">{row.author}</td>
                <td className="whitespace-nowrap px-3 py-3 leading-6"><LicenceLink licence={row.licence} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm leading-6">Other category photos are in the public domain or CC0 and need no attribution. Brand product photos belong to their respective manufacturers.</p>
    </article>
  );
}
