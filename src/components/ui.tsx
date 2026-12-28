import Link from "next/link";
import type { ReactNode } from "react";

export type Language = "sl" | "en";
export type NavigationIcon = "calendar" | "requests" | "bookings";

export const pageWidth = "mx-auto w-[min(1280px,calc(100%_-_32px))]";
export const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 border border-[#285c4b] bg-[#285c4b] px-5 text-[13px] font-semibold text-white transition-colors hover:not-disabled:border-[#1d4638] hover:not-disabled:bg-[#1d4638]";
export const secondaryButton = "inline-flex min-h-11 items-center justify-center gap-2 border border-[#c7d0c4] bg-white px-4 text-[13px] font-semibold text-[#34453f] transition-colors hover:not-disabled:border-[#9aafa0] hover:not-disabled:bg-[#f4f7f0]";
export const dangerButton = "inline-flex min-h-11 items-center justify-center gap-2 border border-[#d7a2a2] bg-white px-4 text-[13px] font-semibold text-[#9b3030] transition-colors hover:not-disabled:bg-[#fff4f3]";
export const confirmedBadgeColors = "bg-[#eeeae1] text-[#35423b]";
export const panelClass = "border border-[#e6e3d8] bg-white p-5 shadow-[0_10px_30px_rgb(62_67_48_/_6%)] sm:p-6";
export const mutedText = "text-[13px] leading-relaxed text-[#5c6e65]";
export const formClass = "grid gap-3 [&_label]:grid [&_label]:gap-1.5 [&_label]:text-[13px] [&_label]:text-[#52635b] [&_input]:min-h-11 [&_input]:min-w-0 [&_input]:w-full [&_input]:border [&_input]:border-[#d8ddd2] [&_input]:bg-white [&_input]:px-3 [&_input]:text-[#25332e] [&_select]:min-h-11 [&_select]:min-w-0 [&_select]:w-full [&_select]:border [&_select]:border-[#d8ddd2] [&_select]:bg-white [&_select]:px-3 [&_select]:text-[#25332e]";

export function noticeClass(error: boolean) {
  return `mb-4 border px-4 py-3 text-[13px] leading-relaxed [overflow-wrap:anywhere] ${error ? "border-[#e8b8b8] bg-[#fff2f1] text-[#8d2929]" : "border-[#bed5c1] bg-[#edf5ed] text-[#245a48]"}`;
}

export function Brand() {
  return (
    <Link href="/" className="inline-flex items-center gap-3 text-[#25332e]" aria-label="Kod Klemze">
      <span className="relative grid size-10 place-items-center overflow-hidden rounded-[12px] bg-[#285c4b] font-['Georgia',serif] text-[21px] text-white">
        K
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-[linear-gradient(90deg,#d5ab74_0_50%,#c97e61_50%_100%)]" />
      </span>
      <span className="font-['Georgia',serif] text-[21px] font-bold tracking-[-0.04em]">Kod Klemze</span>
    </Link>
  );
}

export function AppHeader({ children }: { children: ReactNode }) {
  return (
    <header className={`${pageWidth} flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-[#e5e5d9] py-3`}>
      <Brand />
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </header>
  );
}

export function LanguageSwitch({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return (
    <div className="inline-flex border border-[#dddcd0] bg-[#f0eee6] p-0.5" role="group" aria-label={language === "sl" ? "Jezik" : "Language"}>
      {(["sl", "en"] as const).map((value) => (
        <button key={value} type="button" className="min-h-10 min-w-10 text-[11px] font-bold text-[#5c6e65] uppercase aria-pressed:bg-white aria-pressed:text-[#245a48]" aria-pressed={language === value} onClick={() => onChange(value)}>
          {value}
        </button>
      ))}
    </div>
  );
}

export function NavIcon({ icon }: { icon: NavigationIcon }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0">
      {icon === "calendar" ? <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></> : null}
      {icon === "requests" ? <><path d="M4 5h16v13H9l-5 3V5z" /><path d="M8 10h8M8 14h5" /></> : null}
      {icon === "bookings" ? <><path d="M5 4h14v16H5z" /><path d="M8 9h8M8 13h8M8 17h5" /></> : null}
    </svg>
  );
}
