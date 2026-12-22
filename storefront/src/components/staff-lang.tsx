import { HtmlLang, LanguageProvider, LanguageSwitch } from "@/components/language";
import { readStaffLang } from "@/lib/lang-cookie";
import type { StaffArea } from "@/lib/i18n/langs";

export async function StaffLanguage({ area, children }: { area: StaffArea; children: React.ReactNode }) {
  const lang = await readStaffLang(area);
  return (
    <LanguageProvider lang={lang} scope="staff">
      <HtmlLang lang={lang} />
      {children}
    </LanguageProvider>
  );
}

export function StaffLangSwitch() {
  return <LanguageSwitch compact />;
}
