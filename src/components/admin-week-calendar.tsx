"use client";

import { useMemo } from "react";

import {
  calendarEvents,
  calendarHours,
  segmentsForDay,
  weekDays,
} from "@/lib/admin-calendar";
import type { AdminBooking } from "@/lib/admin-types";
import { isCustomerBookingDay } from "@/lib/availability-search";
import { formatSalonDateTime, SALON_TIME_ZONE } from "@/lib/format";
import { mutedText, secondaryButton } from "@/components/ui";

type Language = "sl" | "en";

const copy = {
  sl: {
    week: "Teden",
    previousWeek: "Prejšnji teden",
    nextWeek: "Naslednji teden",
    pending: "Čaka na potrditev",
    confirmed: "Potrjeno",
    reschedule: "Predlagan nov termin",
    dayAppointments: "Termini izbranega dne",
    empty: "Ni terminov.",
    clockChange: "Ob spremembi ure preverite časovni odmik pri posameznem terminu.",
    showClosedDays: "Prikaži ponedeljek in nedeljo",
  },
  en: {
    week: "Week",
    previousWeek: "Previous week",
    nextWeek: "Next week",
    pending: "Awaiting approval",
    confirmed: "Confirmed",
    reschedule: "Proposed reschedule",
    dayAppointments: "Appointments on the selected day",
    empty: "No appointments.",
    clockChange: "On clock-change days, check the time offset shown for each appointment.",
    showClosedDays: "Show Monday and Sunday",
  },
} as const;

const pixelsPerHour = 40;

function dayLabel(date: string, language: Language, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(language === "sl" ? "sl-SI" : "en-GB", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

function timeLabel(value: string, language: Language, withOffset: boolean) {
  return new Intl.DateTimeFormat(language === "sl" ? "sl-SI" : "en-GB", {
    timeZone: SALON_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    ...(withOffset ? { timeZoneName: "shortOffset" } : {}),
  }).format(new Date(value));
}

export default function AdminWeekCalendar({
  bookings,
  week,
  selectedDay,
  selectedBookingId,
  showClosedDays,
  language,
  onWeekChange,
  onDayChange,
  onBookingSelect,
  onShowClosedDaysChange,
}: {
  bookings: AdminBooking[];
  week: string;
  selectedDay: string;
  selectedBookingId: string | null;
  showClosedDays: boolean;
  language: Language;
  onWeekChange: (offset: number) => void;
  onDayChange: (date: string) => void;
  onBookingSelect: (id: string) => void;
  onShowClosedDaysChange: (show: boolean) => void;
}) {
  const t = copy[language];
  const days = useMemo(() => weekDays(week).filter((date) => showClosedDays || isCustomerBookingDay(date)), [week, showClosedDays]);
  const events = useMemo(() => calendarEvents(bookings), [bookings]);
  const daySegments = useMemo(
    () => days.map((date) => segmentsForDay(events, date)),
    [days, events],
  );
  const hours = calendarHours(daySegments.flat());
  const totalHeight = (hours.end - hours.start) * pixelsPerHour;
  const selectedIndex = Math.max(0, days.indexOf(selectedDay));
  const displayedDay = days[selectedIndex];
  const selectedSegments = daySegments[selectedIndex];
  const agenda = selectedSegments.filter(
    (segment, index) => selectedSegments.findIndex((other) => other.key === segment.key) === index,
  );
  const showClockChange = daySegments.flat().some((segment) => segment.clockChange);

  function eventLabel(segment: (typeof selectedSegments)[number]) {
    return `${segment.title}, ${segment.service}, ${t[segment.kind]}, ${formatSalonDateTime(segment.startsAt, language)}–${timeLabel(segment.endsAt, language, segment.clockChange)}${segment.clockChange ? ` (${timeLabel(segment.startsAt, language, true)})` : ""}`;
  }

  const daySelector = (
    <div className={`grid ${showClosedDays ? "grid-cols-7" : "grid-cols-5"} gap-1`} aria-label={t.dayAppointments}>
      {days.map((date) => (
        <button type="button" className="grid min-h-16 min-w-0 place-items-center rounded-control border border-transparent bg-surface-muted px-0.5 py-2 text-[10px] text-ink-muted transition-colors hover:bg-brand-soft aria-pressed:border-brand-border aria-pressed:bg-brand-soft aria-pressed:text-brand-dark md:bg-surface" key={date} aria-pressed={date === displayedDay} onClick={() => onDayChange(date)}>
          <span>{dayLabel(date, language, { weekday: "short" })}</span>
          <strong className="text-base font-semibold">{dayLabel(date, language, { day: "numeric" })}</strong>
        </button>
      ))}
    </div>
  );
  const kindStyle = {
    confirmed: "border-[#5f9273] bg-[#e3f0e6] text-[#214f40]",
    pending: "border-[#d49a3d] bg-[#fff0d6] text-[#754a0d]",
    reschedule: "border-dashed border-[#9d83cf] bg-[#f0eafe] text-[#563984]",
  } as const;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-ink-muted">{t.week}</p>
          <strong className="mt-1 block text-sm font-semibold text-ink">{dayLabel(days[0], language, { day: "numeric", month: "short" })} – {dayLabel(days[days.length - 1], language, { day: "numeric", month: "short", year: "numeric" })}</strong>
        </div>
        <div className="flex gap-2">
          <button type="button" className={`${secondaryButton} !w-11 !px-0 !text-[22px]`} aria-label={t.previousWeek} onClick={() => onWeekChange(-1)}>‹</button>
          <button type="button" className={`${secondaryButton} !w-11 !px-0 !text-[22px]`} aria-label={t.nextWeek} onClick={() => onWeekChange(1)}>›</button>
        </div>
      </div>
      <button type="button" className={`${secondaryButton} mb-4 !text-xs aria-pressed:border-brand-border aria-pressed:bg-brand-soft`} aria-pressed={showClosedDays} onClick={() => onShowClosedDaysChange(!showClosedDays)}>{t.showClosedDays}</button>
      <div className="md:hidden">{daySelector}</div>
      <div className="hidden overflow-x-auto rounded-card border border-line md:block">
        <div className="min-w-[660px]">
          <div className="grid grid-cols-[48px_minmax(0,1fr)] border-b border-line py-1">
            <div />
            {daySelector}
          </div>
          <div>
            <div className={`grid ${showClosedDays ? "grid-cols-[48px_repeat(7,minmax(0,1fr))]" : "grid-cols-[48px_repeat(5,minmax(0,1fr))]"} py-2`} style={{ height: totalHeight + 16 }}>
              <div className="relative h-full min-w-0" aria-hidden="true">
                {Array.from({ length: hours.end - hours.start + 1 }, (_, index) => (
                  <span className="absolute right-2 -translate-y-1/2 text-[10px] text-ink-muted" key={index} style={{ top: index * pixelsPerHour }}>{String(hours.start + index).padStart(2, "0")}:00</span>
                ))}
              </div>
              {days.map((date, index) => (
                <div className={`relative h-full min-w-0 border-l border-line bg-[repeating-linear-gradient(to_bottom,transparent_0_9px,#eff2ee_9px_10px,transparent_10px_19px,#eff2ee_19px_20px,transparent_20px_29px,#eff2ee_29px_30px,transparent_30px_39px,#e1e7df_39px_40px)] ${date === displayedDay ? "bg-brand-soft" : !isCustomerBookingDay(date) ? "bg-surface-muted" : "bg-surface"}`} key={date}>
                  {daySegments[index].map((segment) => (
                    <button type="button" className={`absolute z-[1] min-h-0 overflow-hidden rounded-sm border border-l-[3px] px-1 py-px text-left text-[10px] leading-3 aria-pressed:z-[2] aria-pressed:outline-2 aria-pressed:outline-solid aria-pressed:outline-[#285c4b] aria-pressed:outline-offset-[-2px] ${kindStyle[segment.kind]}`} key={segment.segmentKey} aria-label={eventLabel(segment)} aria-pressed={selectedBookingId === segment.bookingId} title={eventLabel(segment)} onClick={() => onBookingSelect(segment.bookingId)} style={{
                      top: (segment.topMinutes / 60 - hours.start) * pixelsPerHour,
                      height: segment.durationMinutes / 60 * pixelsPerHour,
                      left: `${segment.lane / segment.lanes * 100}%`,
                      width: `${100 / segment.lanes}%`,
                    }}>
                      <span className="block overflow-hidden text-ellipsis whitespace-nowrap font-semibold">{timeLabel(segment.segmentStartsAt, language, segment.clockChange)} · {segment.title}</span>
                      <span className="block overflow-hidden text-ellipsis whitespace-nowrap">{t[segment.kind]}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 hidden flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-muted md:flex">
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#5f9273]" />{t.confirmed}</span>
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#d49a3d]" />{t.pending}</span>
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#9d83cf]" />{t.reschedule}</span>
      </div>
      {showClockChange && <p className="mt-3 text-xs leading-relaxed text-ink-muted">{t.clockChange}</p>}
      <section className="mt-4 md:hidden" aria-label={t.dayAppointments}>
        <h2 className="mb-3 text-sm font-semibold text-ink">{dayLabel(days[selectedIndex], language, { weekday: "long", day: "numeric", month: "long" })} · {agenda.length}</h2>
        <div className="grid gap-2">
          {agenda.length ? agenda.map((segment) => (
            <button type="button" className={`min-h-14 min-w-0 rounded-control border border-l-[3px] p-3 text-left aria-pressed:outline-2 aria-pressed:outline-solid aria-pressed:outline-[#285c4b] ${kindStyle[segment.kind]}`} key={segment.key} aria-label={eventLabel(segment)} aria-pressed={selectedBookingId === segment.bookingId} onClick={() => onBookingSelect(segment.bookingId)}>
              <strong className="block break-words text-[13px]">{segment.title} · {segment.service}</strong>
              <span className="mt-1 block text-[12px]">{timeLabel(segment.startsAt, language, segment.clockChange)}–{timeLabel(segment.endsAt, language, segment.clockChange)} · {t[segment.kind]}</span>
            </button>
          )) : <p className={`${mutedText} rounded-control bg-surface-muted p-4`}>{t.empty}</p>}
        </div>
      </section>
    </div>
  );
}
