import Link from "next/link";

const tones = {
  primary: "bg-navy text-white border-navy",
  ghost: "bg-white text-ink border-line",
  danger: "bg-white text-bad border-bad",
};

export function tapClass(tone: keyof typeof tones = "ghost", extra = "") {
  return `inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border px-4 text-center text-base font-medium active:translate-y-px ${tones[tone]} ${extra}`;
}

export function TapLink({
  href,
  children,
  tone = "ghost",
  className = "",
}: {
  href: string;
  children: React.ReactNode;
  tone?: keyof typeof tones;
  className?: string;
}) {
  return (
    <Link href={href} className={tapClass(tone, className)}>
      {children}
    </Link>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl border border-bad bg-[#fff1ee] px-4 py-3 text-base font-medium text-bad">
      {message}
    </p>
  );
}

export function PageMain({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3 text-base">{children}</main>;
}
