export function PdpFaqs({
  faqs,
  title,
}: {
  faqs: { question: string; answer: string }[];
  title: string;
}) {
  if (!faqs.length) return null;
  return (
    <details className="mt-3 rounded-[14px] border border-line bg-white p-3">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      {faqs.map((faq) => (
        <div key={faq.question} className="mt-2">
          <p className="font-semibold">{faq.question}</p>
          <p className="text-sm text-steel">{faq.answer}</p>
        </div>
      ))}
    </details>
  );
}
