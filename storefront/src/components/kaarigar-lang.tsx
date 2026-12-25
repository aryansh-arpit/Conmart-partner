"use client";

export function KaarigarLangSwitch({ lang }: { lang: "en" | "hi" | "hinglish" }) {
  async function setLang(next: string) {
    document.cookie = `cm_lang=${next}; path=/; max-age=31536000; samesite=lax`;
    window.location.reload();
  }
  return (
    <div className="flex gap-1 text-xs">
      {(["en", "hi", "hinglish"] as const).map((item) => (
        <button key={item} type="button" onClick={() => setLang(item)} className={`rounded-full px-2 py-1 ${lang === item ? "bg-navy text-white" : "bg-white text-navy"}`}>
          {item === "en" ? "EN" : item === "hi" ? "हिं" : "Hinglish"}
        </button>
      ))}
    </div>
  );
}
