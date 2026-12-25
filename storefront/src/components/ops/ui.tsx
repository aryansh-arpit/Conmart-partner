import Link from "next/link";

const tones = {
  primary: "bg-[#0c3d3b] text-white border-[#0c3d3b]",
  ghost: "bg-white text-[#141414] border-black",
  danger: "bg-white text-[#9d2c1a] border-[#9d2c1a]",
};

export function tapClass(tone: keyof typeof tones = "ghost", extra = "") {
  return `inline-flex min-h-14 min-w-14 items-center justify-center rounded-2xl border-2 px-4 text-center text-xl font-bold active:translate-y-px ${tones[tone]} ${extra}`;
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
    <p role="alert" className="rounded-2xl border-2 border-[#9d2c1a] bg-[#fff1ee] px-4 py-3 text-xl font-bold text-[#9d2c1a]">
      {message}
    </p>
  );
}

export function PageMain({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3">{children}</main>;
}
