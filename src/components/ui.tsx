import Link from "next/link";
import Image from "next/image";
import { Fragment } from "react";
import type { ReactNode } from "react";

export type Language = "sl" | "en";

export const pageWidth = "mx-auto w-[min(1280px,calc(100%_-_32px))]";
export const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-brand bg-brand px-5 text-sm font-semibold text-white transition-colors hover:not-disabled:border-brand-dark hover:not-disabled:bg-brand-dark";
export const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:not-disabled:border-brand-border hover:not-disabled:bg-surface-muted";
export const quietButton = "inline-flex min-h-11 items-center justify-center rounded-control px-3 text-sm font-semibold text-ink-muted transition-colors hover:not-disabled:bg-surface-muted hover:not-disabled:text-ink";
export const dangerButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-sm font-semibold text-[#9b3030] transition-colors hover:not-disabled:border-[#d7a2a2] hover:not-disabled:bg-[#fff4f3]";
export const confirmedBadgeColors = "bg-[#eeeae1] text-[#35423b]";
export const panelClass = "rounded-panel border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6";
export const mutedText = "text-[13px] leading-relaxed text-ink-muted";
export const formClass = "grid gap-3 [&_label]:grid [&_label]:gap-1.5 [&_label]:text-[13px] [&_label]:text-ink-muted [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:w-full [&_input]:rounded-control [&_input]:border [&_input]:border-line-strong [&_input]:bg-surface [&_input]:px-3 [&_input]:text-ink [&_select]:min-h-11 [&_select]:min-w-0 [&_select]:w-full [&_select]:rounded-control [&_select]:border [&_select]:border-line-strong [&_select]:bg-surface [&_select]:px-3 [&_select]:text-ink";

export function noticeClass(error: boolean) {
  return `mb-4 rounded-control border px-4 py-3 text-[13px] leading-relaxed [overflow-wrap:anywhere] ${error ? "border-[#e8b8b8] bg-[#fff2f1] text-[#8d2929]" : "border-[#bed5c1] bg-[#edf5ed] text-[#245a48]"}`;
}

export function Brand() {
  return (
    <Link href="/" className="inline-flex min-w-0 items-center gap-2.5 text-ink" aria-label="Kod Klemze">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand font-['Palatino_Linotype',Palatino,Georgia,serif] text-[21px] leading-none font-bold text-white">K</span>
      <span className="font-['Palatino_Linotype',Palatino,Georgia,serif] text-[21px] leading-none font-bold tracking-[-0.025em] text-brand-dark italic sm:text-[22px]">Kod Klemze</span>
    </Link>
  );
}

export function AppHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className={`${pageWidth} flex min-h-16 items-center justify-between gap-3 py-3`}>
        <Brand />
        <div className="flex shrink-0 items-center justify-end gap-2">{children}</div>
      </div>
    </header>
  );
}

export function HeaderAuthButton({ label, accessibleLabel, action, onClick, disabled }: {
  label: string;
  accessibleLabel?: string;
  action: "signIn" | "signOut";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" aria-label={accessibleLabel} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-brand-soft px-3 text-sm font-semibold text-brand-dark transition-colors hover:not-disabled:bg-brand-border/30" onClick={onClick} disabled={disabled}>
      <svg aria-hidden="true" className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {action === "signIn" ? <><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="m10 17 5-5-5-5M15 12H3" /></> : <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>}
      </svg>
      {label}
    </button>
  );
}

export function AppFooter({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return (
    <footer className={`${pageWidth} flex items-center gap-3 border-t border-line py-5`}>
      <LanguageSwitch language={language} onChange={onChange} />
    </footer>
  );
}

export function RoleSwitch({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 inline-flex min-h-11 max-w-[calc(100%_-_2rem)] items-center justify-center gap-2.5 rounded-full bg-brand-dark px-4 text-sm leading-none font-semibold text-white shadow-md transition-colors hover:bg-brand">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" /></svg>
      <span>{label}</span>
    </Link>
  );
}

export function LanguageSwitch({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return (
    <div className="inline-flex items-center sm:rounded-control sm:border sm:border-line sm:bg-surface-muted sm:p-0.5" role="group" aria-label={language === "sl" ? "Jezik" : "Language"}>
      {(["sl", "en"] as const).map((value) => (
        <Fragment key={value}>
          <button type="button" className="min-h-11 min-w-11 text-xs font-semibold text-ink-muted uppercase aria-pressed:text-brand-dark aria-pressed:underline aria-pressed:decoration-2 aria-pressed:underline-offset-4 sm:min-h-10 sm:min-w-10 sm:rounded-[0.4rem] sm:aria-pressed:bg-surface sm:aria-pressed:no-underline" aria-label={value === "sl" ? "Slovenščina" : "English"} aria-pressed={language === value} onClick={() => onChange(value)}>
            {value}
          </button>
          {value === "sl" && <span className="text-xs text-ink-muted sm:hidden" aria-hidden="true">/</span>}
        </Fragment>
      ))}
    </div>
  );
}

export function GoogleSignInButton({ label, onClick, disabled, className = "" }: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button type="button" className={`inline-flex min-h-11 items-center justify-center gap-2.5 rounded-control border border-[#747775] bg-white px-4 text-sm font-medium text-[#1f1f1f] hover:not-disabled:bg-[#f2f2f2] ${className}`} onClick={onClick} disabled={disabled}>
      <Image src="/google-g-logo.png" alt="" width={18} height={18} />
      {label}
    </button>
  );
}

