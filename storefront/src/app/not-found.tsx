import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="display text-5xl text-navy">Not on this site</h1>
      <p className="mt-2">That page is not in the Conmart catalog.</p>
      <Link href="/" className="mt-4 inline-block font-semibold text-navy">Back to the shop</Link>
    </main>
  );
}
