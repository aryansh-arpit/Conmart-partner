"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { requestOtp, verifyOtp } from "@/lib/actions/store";
import { useLang } from "@/components/language";
import { translateFlash } from "@/lib/i18n/flash";

type LoginContextValue = {
  loggedIn: boolean;
  openLogin: (next?: string) => void;
};

const LoginContext = createContext<LoginContextValue>({
  loggedIn: false,
  openLogin: () => {},
});

export function useLogin() {
  return useContext(LoginContext);
}

function safeNext(next?: string): string {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/account/orders";
}

export function LoginProvider({ loggedIn, children }: { loggedIn: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("/account/orders");
  const openLogin = useCallback((target?: string) => {
    setNext(safeNext(target));
    setOpen(true);
  }, []);
  return (
    <LoginContext.Provider value={{ loggedIn, openLogin }}>
      {children}
      {open ? <LoginDialog next={next} onClose={() => setOpen(false)} /> : null}
    </LoginContext.Provider>
  );
}

function LoginDialog({ next, onClose }: { next: string; onClose: () => void }) {
  const router = useRouter();
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 md:items-center md:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
        data-testid="login-dialog"
        className="max-h-[92dvh] w-full overflow-auto rounded-t-3xl bg-paper p-5 shadow-2xl md:max-w-md md:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-line md:hidden" aria-hidden />
        <div className="mb-2 flex justify-end">
          <LoginCloseButton onClose={onClose} />
        </div>
        <CustomerLogin
          key={next}
          next={next}
          onAuthenticated={() => {
            onClose();
            router.push(next);
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}

function LoginCloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  return <button type="button" aria-label={t("nav_close")} onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-xl text-steel">×</button>;
}

function nationalDigits(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length >= 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, 10);
}

function blankDigits(): string[] {
  return ["", "", "", "", "", ""];
}

export function CustomerLogin({ next, onAuthenticated }: { next: string; onAuthenticated?: () => void }) {
  const { t, lang } = useLang();
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [digits, setDigits] = useState<string[]>(blankDigits);
  const [error, setError] = useState("");
  const [devCode, setDevCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const boxes = useRef<Array<HTMLInputElement | null>>([]);
  const lock = useRef(false);
  const valid = /^[6-9]\d{9}$/.test(phone);

  useEffect(() => {
    if (step !== "otp" || cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [step, cooldown]);

  useEffect(() => {
    if (step === "otp") boxes.current[0]?.focus();
  }, [step]);

  function finish() {
    if (onAuthenticated) onAuthenticated();
    else {
      router.push(safeNext(next));
      router.refresh();
    }
  }

  async function send(current: string) {
    setSending(true);
    setError("");
    const data = new FormData();
    data.set("phone", current);
    data.set("channel", "sms");
    try {
      const result = await requestOtp(data);
      if (result.error || !result.sent) {
        setError(result.error ? translateFlash(lang, result.error) : t("otp_send_fail_ui"));
        return;
      }
      setDevCode(result.dev && result.devCode ? result.devCode : "");
      setDigits(blankDigits());
      lock.current = false;
      setStep("otp");
      setCooldown(30);
    } catch {
      setError(t("otp_send_fail_ui"));
    } finally {
      setSending(false);
    }
  }

  async function submitCode(code: string) {
    if (lock.current || code.length !== 6) return;
    lock.current = true;
    setVerifying(true);
    setError("");
    const data = new FormData();
    data.set("phone", phone);
    data.set("code", code);
    data.set("channel", "sms");
    try {
      const result = await verifyOtp(data);
      if (result.error || !result.ok) {
        setError(result.error ? translateFlash(lang, result.error) : t("otp_mismatch_ui"));
        lock.current = false;
        return;
      }
      finish();
    } catch {
      setError(t("otp_generic_ui"));
      lock.current = false;
    } finally {
      setVerifying(false);
    }
  }

  function commit(nextDigits: string[], focusIndex: number) {
    setDigits(nextDigits);
    setError("");
    window.requestAnimationFrame(() => {
      const box = boxes.current[focusIndex];
      box?.focus();
      box?.select();
    });
    const code = nextDigits.join("");
    if (code.length === 6) void submitCode(code);
  }

  function onDigitChange(index: number, value: string) {
    const only = value.replace(/\D/g, "");
    if (!only) {
      const nextDigits = [...digits];
      nextDigits[index] = "";
      commit(nextDigits, index);
      return;
    }
    if (only.length === 1) {
      const nextDigits = [...digits];
      nextDigits[index] = only;
      commit(nextDigits, Math.min(index + 1, 5));
      return;
    }
    const nextDigits = [...digits];
    let cursor = index;
    for (const char of only) {
      if (cursor > 5) break;
      nextDigits[cursor] = char;
      cursor += 1;
    }
    commit(nextDigits, Math.min(cursor, 5));
  }

  function onDigitKey(index: number, event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Backspace" || digits[index] || index === 0) return;
    event.preventDefault();
    const nextDigits = [...digits];
    nextDigits[index - 1] = "";
    commit(nextDigits, index - 1);
  }

  function onPaste(event: ReactClipboardEvent<HTMLInputElement>) {
    const only = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!only) return;
    event.preventDefault();
    const nextDigits = blankDigits();
    for (let i = 0; i < 6 && i < only.length; i += 1) nextDigits[i] = only[i] || "";
    commit(nextDigits, Math.min(only.length, 5));
  }

  return (
    <div className={onAuthenticated ? "" : "rounded-3xl border border-line bg-white p-5"}>
      {step === "phone" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || sending) return;
            void send(phone);
          }}
          className="space-y-4"
        >
          <div>
            <h1 id="login-title" className="text-2xl font-semibold">{t("login")}</h1>
            <p className="mt-1 text-sm text-steel">{t("login_help_otp")}</p>
          </div>
          <label className="block text-sm font-semibold" htmlFor="login-phone">
            {t("mobile_number")}
            <span className="mt-1 flex h-12 overflow-hidden rounded-xl border border-line bg-white font-normal">
              <span className="grid place-items-center border-r border-line px-3 text-base font-semibold">+91</span>
              <input
                id="login-phone"
                data-testid="login-phone"
                value={phone}
                onChange={(event) => setPhone(nationalDigits(event.target.value))}
                inputMode="numeric"
                autoComplete="tel-national"
                autoFocus
                aria-label={t("mobile_number")}
                className="min-w-0 flex-1 px-3 text-base outline-none"
              />
            </span>
          </label>
          {error ? <p className="text-sm text-bad" role="alert">{error}</p> : null}
          <button
            type="submit"
            data-testid="login-continue"
            disabled={!valid || sending}
            className="h-12 w-full rounded-xl bg-navy text-sm font-semibold text-white disabled:opacity-40"
          >
            {sending ? t("sending") : t("continue")}
          </button>
        </form>
      ) : (
        <div className="space-y-4">
          <div>
            <h1 id="login-title" className="text-2xl font-semibold">{t("enter_otp")}</h1>
            <p className="mt-1 text-sm text-steel">{t("sent_to", { phone: `${phone.slice(0, 5)} ${phone.slice(5)}` })}</p>
            <button
              type="button"
              className="mt-1 text-sm font-semibold text-navy"
              onClick={() => {
                setStep("phone");
                setError("");
                setDevCode("");
                setDigits(blankDigits());
                lock.current = false;
              }}
            >
              {t("change_number")}
            </button>
          </div>
          {devCode ? (
            <p data-testid="otp-banner" className="rounded-xl border border-yellow-500 bg-yellow-100 px-3 py-2 text-sm font-medium text-yellow-950">
              {t("test_otp", { code: devCode })} {t("test_otp_only")}
            </p>
          ) : null}
          <div className="flex justify-between gap-2">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(node) => { boxes.current[index] = node; }}
                value={digit}
                onChange={(event) => onDigitChange(index, event.target.value)}
                onKeyDown={(event) => onDigitKey(index, event)}
                onPaste={onPaste}
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                name={index === 0 ? "one-time-code" : undefined}
                aria-label={t("otp_digit", { n: index + 1 })}
                disabled={verifying}
                className="h-12 w-11 rounded-xl border border-line bg-white text-center text-xl font-medium outline-none focus:border-navy disabled:opacity-60"
              />
            ))}
          </div>
          {error ? <p className="text-sm text-bad" role="alert">{error}</p> : null}
          {verifying ? <p className="text-sm text-steel">{t("checking_code")}</p> : null}
          <button
            type="button"
            disabled={cooldown > 0 || sending}
            onClick={() => { if (cooldown === 0) void send(phone); }}
            className="h-11 text-sm font-semibold text-navy disabled:text-steel"
          >
            {cooldown > 0 ? t("resend_in", { n: cooldown }) : sending ? t("sending") : t("resend")}
          </button>
        </div>
      )}
    </div>
  );
}

export function ProceedCheckout({ href, label, disabled = false, disabledHint }: { href: string; label: string; disabled?: boolean; disabledHint?: string }) {
  const { loggedIn, openLogin } = useLogin();
  const className = "flex h-12 w-full items-center justify-center rounded-xl bg-coral-dk font-semibold text-white";
  if (disabled) {
    return (
      <button
        type="button"
        aria-disabled="true"
        title={disabledHint}
        data-testid="proceed-checkout"
        data-disabled="true"
        onClick={(event) => event.preventDefault()}
        className="flex h-12 w-full cursor-not-allowed items-center justify-center rounded-xl bg-[#d9dbd8] font-semibold text-steel"
      >
        {label}
      </button>
    );
  }
  if (loggedIn) {
    return <Link href={href} className={className} data-testid="proceed-checkout">{label}</Link>;
  }
  return (
    <button type="button" className={className} data-testid="proceed-checkout" onClick={() => openLogin(href)}>
      {label}
    </button>
  );
}
