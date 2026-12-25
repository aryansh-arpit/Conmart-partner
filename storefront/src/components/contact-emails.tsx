import { CONMART_EMAILS } from "@/lib/contact-emails";

export function ContactEmailBlock() {
  return (
    <div className="min-w-0 max-w-full" data-contact-emails="1">
      <a
        href={`mailto:${CONMART_EMAILS.support}`}
        className="flex min-h-11 max-w-full items-center break-all text-2xl font-extrabold leading-tight text-navy"
      >
        {CONMART_EMAILS.support}
      </a>
      <a
        href={`mailto:${CONMART_EMAILS.info}`}
        className="flex min-h-11 max-w-full items-center break-all text-sm leading-6 text-navy"
      >
        {CONMART_EMAILS.info}
      </a>
      <a
        href={`mailto:${CONMART_EMAILS.sales}`}
        className="flex min-h-11 max-w-full items-center break-all text-sm leading-6 text-navy"
      >
        {CONMART_EMAILS.sales}
      </a>
    </div>
  );
}
