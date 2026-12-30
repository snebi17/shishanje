"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import Pagination from "@/components/pagination";
import { mutedText, secondaryButton } from "@/components/ui";
import { addCalendarDays, calendarDateInTimeZone, calendarMonthDays, findFirstAvailableDay, shiftCalendarMonth } from "@/lib/availability-search";
import { SALON_TIME_ZONE } from "@/lib/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type Slot = { starts_at: string; ends_at: string };
type Language = "sl" | "en";
type PickerError = { kind: "timeout" | "unavailable" } | { kind: "request"; message: string };

class ServiceUnavailableError extends Error {}

const desktopQuery = "(min-width: 48rem)";

function subscribeToDesktopChange(callback: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function isDesktop() {
  return window.matchMedia(desktopQuery).matches;
}

function isServerDesktop() {
  return false;
}

function formatCalendarDate(value: string, formatter: Intl.DateTimeFormat) {
  return formatter.format(new Date(`${value}T12:00:00Z`));
}

const words = {
  sl: {
    date: "Izberite dan",
    previousMonth: "Prejšnji mesec",
    nextMonth: "Naslednji mesec",
    close: "Zapri",
    morning: "Dopoldne",
    afternoon: "Popoldne",
    evening: "Zvečer",
    weekdays: ["Pon", "Tor", "Sre", "Čet", "Pet", "Sob", "Ned"],
    searching: "Iskanje prvega prostega termina …",
    loading: "Preverjanje prostih terminov …",
    empty: "Za ta dan ni prostih terminov.",
    timeout: "Prvega prostega termina ni bilo mogoče najti pravočasno. Poskusite znova ali izberite datum.",
    unavailable: "Izbrana storitev ni na voljo.",
    retry: "Poišči prvi prosti termin",
    previous: "Nazaj",
    next: "Naprej",
  },
  en: {
    date: "Choose a day",
    previousMonth: "Previous month",
    nextMonth: "Next month",
    close: "Close",
    morning: "Morning",
    afternoon: "Afternoon",
    evening: "Evening",
    weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    searching: "Finding the first available appointment …",
    loading: "Checking available times …",
    empty: "No times are available on this day.",
    timeout: "The first available appointment could not be found in time. Try again or choose a date.",
    unavailable: "The selected service is unavailable.",
    retry: "Find the first available appointment",
    previous: "Back",
    next: "Next",
  },
} as const;

export default function AvailabilityPicker({
  dateInputId,
  serviceId,
  language,
  selectedSlot,
  onSelect,
  onLoadingChange,
  active = true,
}: {
  dateInputId: string;
  serviceId: string;
  language: Language;
  selectedSlot: Slot | null;
  onSelect: (slot: Slot | null) => void;
  onLoadingChange: (loading: boolean) => void;
  active?: boolean;
}) {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [pageAnchor, setPageAnchor] = useState(0);
  const [loading, setLoading] = useState<"search" | "date" | null>(null);
  const [error, setError] = useState<PickerError | null>(null);
  const [today, setToday] = useState("");
  const [visibleMonth, setVisibleMonth] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  const calendarDialog = useRef<HTMLDialogElement>(null);
  const dateStrip = useRef<HTMLDivElement>(null);
  const initialSlot = useRef(selectedSlot);
  const lastLoadedAt = useRef(0);
  const wasActive = useRef(active);
  const t = words[language];
  const pageSize = useSyncExternalStore(subscribeToDesktopChange, isDesktop, isServerDesktop) ? 30 : 6;
  const pages = Math.ceil(slots.length / pageSize);
  const page = Math.min(Math.floor(pageAnchor / pageSize), Math.max(0, pages - 1));
  const locale = language === "sl" ? "sl-SI" : "en-GB";
  const monthDays = visibleMonth ? calendarMonthDays(visibleMonth) : null;
  const formatters = useMemo(() => ({
    month: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }),
    fullDate: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
    date: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
    weekday: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }),
    time: new Intl.DateTimeFormat(locale, { timeZone: SALON_TIME_ZONE, hour: "2-digit", minute: "2-digit" }),
    hour: new Intl.DateTimeFormat("en-GB", { timeZone: SALON_TIME_ZONE, hour: "2-digit", hourCycle: "h23" }),
  }), [locale]);

  useEffect(() => {
    const updateToday = () => {
      const currentDate = calendarDateInTimeZone(new Date(), SALON_TIME_ZONE);
      startTransition(() => {
        setToday(currentDate);
        setVisibleMonth((month) => month || currentDate.slice(0, 7));
      });
    };
    updateToday();
    const timer = window.setInterval(updateToday, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async (requestedDate?: string, preservedSlot?: Slot | null, selectFirst = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort("timeout"), 20_000);
    setDate(requestedDate ?? "");
    if (requestedDate && preservedSlot) setVisibleMonth(requestedDate.slice(0, 7));
    setSlots([]);
    setPageAnchor(0);
    setError(null);
    setLoading(requestedDate ? "date" : "search");
    onLoadingChange(true);

    try {
      const supabase = createSupabaseBrowserClient();
      const getSlots = async (day: string) => {
        const { data, error: queryError } = await supabase
          .rpc("get_available_slots", { p_service_id: serviceId, p_date: day })
          .abortSignal(controller.signal);
        if (queryError) throw new Error(queryError.message);
        controller.signal.throwIfAborted();
        return data ?? [];
      };

      let result: { date: string; slots: Slot[] };
      if (requestedDate) {
        result = { date: requestedDate, slots: await getSlots(requestedDate) };
      } else {
        result = await findFirstAvailableDay(
          calendarDateInTimeZone(new Date(), SALON_TIME_ZONE),
          async (fromDate, days) => {
            const { data, error: queryError } = await supabase
              .rpc("get_first_available_slots", {
                p_service_id: serviceId,
                p_from_date: fromDate,
                p_days: days,
              })
              .abortSignal(controller.signal);
            if (queryError?.code === "P2002") throw new ServiceUnavailableError(queryError.message);
            if (queryError) throw new Error(queryError.message);
            if (!data) throw new Error("Could not load available times.");
            const first = data[0];
            return first
              ? { date: first.available_date, slots: data.map(({ starts_at, ends_at }) => ({ starts_at, ends_at })) }
              : null;
          },
          controller.signal,
        );
      }

      if (activeRequest.current !== controller) return;
      controller.signal.throwIfAborted();
      lastLoadedAt.current = Date.now();
      setDate(result.date);
      if (!requestedDate) setVisibleMonth(result.date.slice(0, 7));
      setSlots(result.slots);
      if (preservedSlot) {
        const index = result.slots.findIndex((slot) => slot.starts_at === preservedSlot.starts_at);
        if (index < 0) onSelect(null);
        else setPageAnchor(index);
      } else if (selectFirst) {
        onSelect(result.slots[0] ?? null);
      }
    } catch (requestError) {
      if (activeRequest.current !== controller) return;
      onSelect(null);
      if (controller.signal.aborted) {
        if (controller.signal.reason === "timeout") setError({ kind: "timeout" });
      } else if (requestError instanceof ServiceUnavailableError) {
        setError({ kind: "unavailable" });
      } else {
        setError({
          kind: "request",
          message: requestError instanceof Error ? requestError.message : "Could not load available times.",
        });
      }
    } finally {
      window.clearTimeout(timeout);
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(null);
        onLoadingChange(false);
      }
    }
  }, [onLoadingChange, onSelect, serviceId]);

  useEffect(() => {
    const slot = initialSlot.current;
    const timer = window.setTimeout(() => {
      void load(slot ? calendarDateInTimeZone(new Date(slot.starts_at), SALON_TIME_ZONE) : undefined, slot);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      const request = activeRequest.current;
      activeRequest.current = null;
      request?.abort();
    };
  }, [load]);

  useEffect(() => {
    const becameActive = active && !wasActive.current;
    wasActive.current = active;
    if (!becameActive || activeRequest.current || !lastLoadedAt.current ||
        Date.now() - lastLoadedAt.current < 30_000) return;
    void load(
      selectedSlot ? calendarDateInTimeZone(new Date(selectedSlot.starts_at), SALON_TIME_ZONE) : undefined,
      selectedSlot,
    );
  }, [active, load, selectedSlot]);

  useEffect(() => {
    const strip = dateStrip.current;
    const selected = strip?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!strip || !selected) return;
    const containerBounds = strip.getBoundingClientRect();
    const selectedBounds = selected.getBoundingClientRect();
    if (selectedBounds.left < containerBounds.left) strip.scrollLeft -= containerBounds.left - selectedBounds.left;
    if (selectedBounds.right > containerBounds.right) strip.scrollLeft += selectedBounds.right - containerBounds.right;
  }, [date, today]);

  function chooseDate(nextDate: string) {
    if (calendarDialog.current?.open) calendarDialog.current.close();
    onSelect(null);
    void load(nextDate);
  }

  function findFirstAvailable() {
    if (calendarDialog.current?.open) calendarDialog.current.close();
    onSelect(null);
    void load(undefined, undefined, true);
  }

  const stripAnchor = date || today;
  const firstStripDay = stripAnchor ? addCalendarDays(stripAnchor, -2) : "";
  const stripStart = firstStripDay && today ? (firstStripDay < today ? today : firstStripDay) : "";
  const stripDays = stripStart ? Array.from({ length: 7 }, (_, index) => addCalendarDays(stripStart, index)) : [];
  const periods = ["morning", "afternoon", "evening"] as const;
  const visibleSlots = slots.slice(page * pageSize, (page + 1) * pageSize).map((slot, index) => {
    const hour = Number(formatters.hour.format(new Date(slot.starts_at)));
    const period = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
    return { slot, index, period };
  });
  const calendar = (
      <section aria-label={t.date} className="rounded-card border border-line bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-base font-semibold text-ink capitalize" aria-live="polite">
            {visibleMonth ? formatCalendarDate(`${visibleMonth}-01`, formatters.month) : t.date}
          </p>
          <div className="flex shrink-0 gap-1">
            <button type="button" className="grid size-10 place-items-center rounded-control text-xl text-ink-muted hover:not-disabled:bg-surface-muted" aria-label={t.previousMonth} disabled={!today || !visibleMonth || visibleMonth <= today.slice(0, 7)} onClick={() => setVisibleMonth(shiftCalendarMonth(visibleMonth, -1))}>‹</button>
            <button type="button" className="grid size-10 place-items-center rounded-control text-xl text-ink-muted hover:not-disabled:bg-surface-muted" aria-label={t.nextMonth} disabled={!visibleMonth || visibleMonth >= "9999-12"} onClick={() => setVisibleMonth(shiftCalendarMonth(visibleMonth, 1))}>›</button>
          </div>
        </div>
        <div className="grid grid-cols-7 text-center text-xs text-ink-muted" aria-hidden="true">
          {t.weekdays.map((day) => <span className="py-2" key={day}>{day}</span>)}
        </div>
        {monthDays && <div className="grid grid-cols-7">
          {Array.from({ length: monthDays.leadingDays }, (_, index) => <span key={`empty-${index}`} />)}
          {monthDays.days.map((day) => (
            <button
              type="button"
              key={day}
              className="mx-auto grid aspect-square w-full max-w-10 place-items-center rounded-full text-sm text-ink-muted transition-colors hover:not-disabled:bg-brand-soft aria-pressed:bg-brand aria-pressed:font-semibold aria-pressed:text-white aria-pressed:hover:bg-brand-dark disabled:text-ink-muted/50"
              aria-label={formatCalendarDate(day, formatters.fullDate)}
              aria-pressed={day === date}
              aria-current={day === today ? "date" : undefined}
              disabled={!today || day < today}
              onClick={() => chooseDate(day)}
            >
              {Number(day.slice(-2))}
            </button>
          ))}
        </div>}
        <button type="button" className={`${secondaryButton} mt-4 w-full !text-xs`} disabled={loading === "search"} onClick={findFirstAvailable}>{t.retry}</button>
      </section>
  );

  return (
    <div className="@container">
      <div className="grid items-start gap-6 @min-[560px]:grid-cols-[minmax(240px,280px)_minmax(0,1fr)]">
        <div className="hidden @min-[560px]:block">{calendar}</div>
        <div className="min-w-0 @min-[560px]:hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <button type="button" className="min-h-11 text-left text-sm font-semibold text-ink capitalize hover:text-brand-dark" aria-label={t.date} aria-haspopup="dialog" aria-controls={dateInputId} onClick={() => { if (date || today) setVisibleMonth((date || today).slice(0, 7)); calendarDialog.current?.showModal(); }}>
              {stripAnchor ? formatCalendarDate(`${stripAnchor.slice(0, 7)}-01`, formatters.month) : t.date} <span aria-hidden="true">⌄</span>
            </button>
            <button type="button" className="min-h-11 text-left text-xs font-semibold text-brand-dark hover:underline" disabled={loading === "search"} onClick={findFirstAvailable}>{t.retry}</button>
          </div>
          <div ref={dateStrip} className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={t.date}>
            {stripDays.map((day) => (
              <button
                type="button"
                key={day}
                className="grid min-h-17 min-w-14 shrink-0 place-items-center rounded-card border border-transparent bg-surface-muted px-2 py-2 text-ink-muted transition-colors hover:not-disabled:border-brand-border aria-pressed:border-brand aria-pressed:bg-surface aria-pressed:text-brand-dark"
                aria-label={formatCalendarDate(day, formatters.fullDate)}
                aria-pressed={day === date}
                aria-current={day === today ? "date" : undefined}
                onClick={() => { setVisibleMonth(day.slice(0, 7)); chooseDate(day); }}
              >
                <span className="text-xs text-ink-muted uppercase">{formatCalendarDate(day, formatters.weekday)}</span>
                <span className="text-lg font-semibold">{Number(day.slice(-2))}</span>
              </button>
            ))}
          </div>
        </div>
        <dialog id={dateInputId} ref={calendarDialog} aria-labelledby={`${dateInputId}-title`} className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-panel border-0 bg-surface px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-xl backdrop:bg-black/40" onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id={`${dateInputId}-title`} className="text-xl font-semibold">{t.date}</h2>
            <button type="button" className="grid size-11 place-items-center rounded-control text-2xl hover:bg-surface-muted" aria-label={t.close} onClick={() => calendarDialog.current?.close()}>×</button>
          </div>
          {calendar}
        </dialog>
        <div className="@container min-w-0">
          {date && <p className="mb-4 text-lg font-semibold text-ink capitalize" aria-live="polite">{formatCalendarDate(date, formatters.date)}</p>}
          {loading ? (
            <p className={mutedText} role="status">{loading === "search" ? t.searching : t.loading}</p>
          ) : error ? (
            <div className="rounded-card border border-dashed border-line-strong p-3 text-[13px] leading-relaxed text-ink-muted" role="alert">
              {error.kind === "request" ? error.message : t[error.kind]}
            </div>
          ) : date && slots.length ? (
            <>
              {periods.map((period) => {
                const periodSlots = visibleSlots.filter((item) => item.period === period);
                if (!periodSlots.length) return null;
                return (
                  <section key={period} className="mb-5" aria-label={t[period]}>
                    <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{t[period]}</h3>
                    <div className="grid grid-cols-3 gap-2 md:@min-[328px]:grid-cols-4 md:@min-[510px]:grid-cols-6">
                      {periodSlots.map(({ slot, index }) => (
                        <button className="min-h-14 min-w-0 rounded-card border border-line bg-surface px-2 text-sm font-semibold text-ink transition-colors hover:not-disabled:aria-[pressed=false]:border-brand-border hover:not-disabled:aria-[pressed=false]:bg-surface-muted aria-pressed:border-brand aria-pressed:bg-brand-soft aria-pressed:text-brand-dark" type="button" key={slot.starts_at} aria-pressed={selectedSlot?.starts_at === slot.starts_at} onClick={() => { setPageAnchor(page * pageSize + index); onSelect(slot); }}>
                          {formatters.time.format(new Date(slot.starts_at))}
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
              <Pagination page={page} pages={pages} onChange={(nextPage) => setPageAnchor(nextPage * pageSize)} previous={t.previous} next={t.next} />
            </>
          ) : date ? (
            <div className="rounded-card bg-surface-muted p-6 text-center text-sm leading-relaxed text-ink-muted">
              <p>{t.empty}</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
