import { staffLogin } from "@/lib/actions/admin";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <p className="display text-4xl text-navy">CONMART</p>
      <h1 className="mt-1 text-lg">Staff login</h1>
      <form action={staffLogin} className="mt-4 space-y-3 rounded-2xl border border-line bg-white p-4">
        <label className="block text-sm font-semibold">Email<input name="email" type="email" autoComplete="username" required className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-base font-normal" /></label>
        <label className="block text-sm font-semibold">Password<input name="password" type="password" autoComplete="current-password" required className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-base font-normal" /></label>
        {error === "rate" ? <p className="text-sm text-bad">Too many attempts. Wait 15 minutes and try again.</p> : null}
        {error && error !== "rate" ? <p className="text-sm text-bad">Those details did not match an active staff account.</p> : null}
        <button className="h-11 w-full rounded-lg bg-amber font-semibold text-navy">Log in</button>
      </form>
    </main>
  );
}
