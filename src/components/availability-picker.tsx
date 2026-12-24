"use client";

import { startTransition, useCallback, useEffect, useRef, useState } from "react";

import Pagination from "@/components/pagination";
import { addCalendarDays, calendarDateInTimeZone, findFirstAvailableDay } from "@/lib/availability-search";
import { SALON_TIME_ZONE } from "@/lib/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type Slot = { starts_at: string; ends_at: string };
type Language = "sl" | "en";
type PickerError = { kind: "timeout" | "unavailable" } | { kind: "request"; message: string };

class ServiceUnavailableError extends Error {}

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
  serviceId,
  language,
  selectedSlot,
  onSelect,
  onLoadingChange,
  active = true,
}: {
  serviceId: string;
  language: Language;
  selectedSlot: Slot | null;
  onSelect: (slot: Slot | null) => void;
  onLoadingChange: (loading: boolean) => void;
  active?: boolean;
}) {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState<"search" | "date" | null>(null);
  const [error, setError] = useState<PickerError | null>(null);
  const [today, setToday] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  const initialSlot = useRef(selectedSlot);
  const lastLoadedAt = useRef(0);
  const wasActive = useRef(active);
  const t = words[language];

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
    setPage(0);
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
        else setPage(Math.floor(index / 6));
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
      setPage(0);
      setLoading(null);
      setError(null);
      onLoadingChange(false);
    }
  }

  return (
    <div className="availability-picker">
      <label className="field-label" htmlFor={`availability-date-${serviceId}`}>{t.date}</label>
      <div className="date-controls">
        <button type="button" className="button button-light" aria-label={t.previousDay} disabled={!today || !date || date <= today} onClick={() => chooseDate(addCalendarDays(date, -1))}>‹</button>
        <input id={`availability-date-${serviceId}`} className="date-input" type="date" min={today || undefined} disabled={!today} value={date} onChange={(event) => chooseDate(event.target.value)} />
        <button type="button" className="button button-light" aria-label={t.nextDay} disabled={!date} onClick={() => chooseDate(addCalendarDays(date, 1))}>›</button>
      </div>
      <span className="field-label">{SALON_TIME_ZONE}</span>
      {loading ? (
        <p className="loading" role="status">{loading === "search" ? t.searching : t.loading}</p>
      ) : error ? (
        <div className="empty-state" role="alert">
          {error.kind === "request" ? error.message : t[error.kind]}
          <button type="button" className="text-button retry-search" onClick={() => { onSelect(null); void load(); }}>{t.retry}</button>
        </div>
      ) : date && slots.length ? (
        <>
          <div className="slot-list">
            {slots.slice(page * 6, page * 6 + 6).map((slot) => (
              <button className="slot-button" type="button" key={slot.starts_at} aria-pressed={selectedSlot?.starts_at === slot.starts_at} onClick={() => onSelect(slot)}>
                {new Intl.DateTimeFormat(language === "sl" ? "sl-SI" : "en-GB", {
                  timeZone: SALON_TIME_ZONE, hour: "2-digit", minute: "2-digit",
                }).format(new Date(slot.starts_at))}
              </button>
            ))}
          </div>
          <Pagination page={page} pages={Math.ceil(slots.length / 6)} onChange={setPage} previous={t.previous} next={t.next} />
        </>
      ) : date ? (
        <div className="empty-state">{t.empty}</div>
      ) : null}
    </div>
  );
}
