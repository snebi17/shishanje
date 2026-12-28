"use client";

import { startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import Pagination from "@/components/pagination";
import { mutedText, secondaryButton } from "@/components/ui";
import { addCalendarDays, calendarDateInTimeZone, findFirstAvailableDay } from "@/lib/availability-search";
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

const words = {
  sl: {
    date: "Izberite dan",
    previousDay: "Prejšnji dan",
    nextDay: "Naslednji dan",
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
    previousDay: "Previous day",
    nextDay: "Next day",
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
  const activeRequest = useRef<AbortController | null>(null);
  const initialSlot = useRef(selectedSlot);
  const lastLoadedAt = useRef(0);
  const wasActive = useRef(active);
  const t = words[language];
  const pageSize = useSyncExternalStore(subscribeToDesktopChange, isDesktop, isServerDesktop) ? 30 : 6;
  const pages = Math.ceil(slots.length / pageSize);
  const page = Math.min(Math.floor(pageAnchor / pageSize), Math.max(0, pages - 1));

  useEffect(() => {
    const updateToday = () => {
      const currentDate = calendarDateInTimeZone(new Date(), SALON_TIME_ZONE);
      startTransition(() => setToday(currentDate));
    };
    updateToday();
    const timer = window.setInterval(updateToday, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async (requestedDate?: string, preservedSlot?: Slot | null) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort("timeout"), 20_000);
    setDate(requestedDate ?? "");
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
      setSlots(result.slots);
      if (preservedSlot) {
        const index = result.slots.findIndex((slot) => slot.starts_at === preservedSlot.starts_at);
        if (index < 0) onSelect(null);
        else setPageAnchor(index);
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

  function chooseDate(nextDate: string) {
    onSelect(null);
    if (nextDate) {
      void load(nextDate);
    } else {
      const request = activeRequest.current;
      activeRequest.current = null;
      request?.abort();
      setDate("");
      setSlots([]);
      setPageAnchor(0);
      setLoading(null);
      setError(null);
      onLoadingChange(false);
    }
  }

  return (
    <div className="@container">
      <label className="my-3 mb-2 block text-[13px] font-semibold text-[#34453f]" htmlFor={dateInputId}>{t.date}</label>
      <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] gap-2">
        <button type="button" className={`${secondaryButton} !px-0 !text-[22px]`} aria-label={t.previousDay} disabled={!today || !date || date <= today} onClick={() => chooseDate(addCalendarDays(date, -1))}>‹</button>
        <input id={dateInputId} className="min-h-11 min-w-0 w-full border border-[#d8ddd2] bg-white px-3 text-[#25332e]" type="date" min={today || undefined} disabled={!today} value={date} onChange={(event) => chooseDate(event.target.value)} />
        <button type="button" className={`${secondaryButton} !px-0 !text-[22px]`} aria-label={t.nextDay} disabled={!date} onClick={() => chooseDate(addCalendarDays(date, 1))}>›</button>
      </div>
      <div className="mt-4">
        {loading ? (
          <p className={mutedText} role="status">{loading === "search" ? t.searching : t.loading}</p>
        ) : error ? (
          <div className="border border-dashed border-[#c9cdbf] p-3 text-[13px] leading-relaxed text-[#5c6e65]" role="alert">
            {error.kind === "request" ? error.message : t[error.kind]}
            <button type="button" className={`${secondaryButton} mt-2 text-left`} onClick={() => { onSelect(null); void load(); }}>{t.retry}</button>
          </div>
        ) : date && slots.length ? (
          <>
            <div className="grid grid-cols-3 gap-2 md:@min-[304px]:grid-cols-6">
              {slots.slice(page * pageSize, (page + 1) * pageSize).map((slot, index) => (
                <button className="min-h-11 min-w-0 border border-[#d8ddd2] bg-white px-2 text-[13px] font-semibold text-[#25332e] transition-colors hover:not-disabled:border-[#9aafa0] aria-pressed:border-[#84a18e] aria-pressed:bg-[#e3efe3] aria-pressed:text-[#245a48]" type="button" key={slot.starts_at} aria-pressed={selectedSlot?.starts_at === slot.starts_at} onClick={() => { setPageAnchor(page * pageSize + index); onSelect(slot); }}>
                  {new Intl.DateTimeFormat(language === "sl" ? "sl-SI" : "en-GB", {
                    timeZone: SALON_TIME_ZONE, hour: "2-digit", minute: "2-digit",
                  }).format(new Date(slot.starts_at))}
                </button>
              ))}
            </div>
            <Pagination page={page} pages={pages} onChange={(nextPage) => setPageAnchor(nextPage * pageSize)} previous={t.previous} next={t.next} />
          </>
        ) : date ? (
          <div className="border border-dashed border-[#c9cdbf] p-3 text-[13px] leading-relaxed text-[#5c6e65]">{t.empty}</div>
        ) : null}
      </div>
    </div>
  );
}
