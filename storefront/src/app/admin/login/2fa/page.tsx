import { verifyStaffTotp } from "@/lib/actions/admin";

export const dynamic = "force-dynamic";

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <h1 className="display text-4xl text-navy">Check your code</h1>
      <p className="mt-2 text-sm text-steel">Enter the 6-digit code from your authenticator app.</p>
      <form action={verifyStaffTotp} className="mt-4 space-y-3 rounded-2xl border border-line bg-white p-4">
        <input name="code" inputMode="numeric" autoComplete="one-time-code" required className="h-11 w-full rounded-lg border border-line px-3 text-base" />
        {error ? <p className="text-sm text-bad">That code did not match.</p> : null}
        <button className="h-11 w-full rounded-lg bg-amber font-semibold text-navy">Continue</button>
      </form>
    </main>
  );
}
