"use client";

import { useMemo } from "react";

import {
  calendarEvents,
  calendarHours,
  segmentsForDay,
  weekDays,
} from "@/lib/admin-calendar";
import type { AdminBooking } from "@/lib/admin-types";
import { formatSalonDateTime, SALON_TIME_ZONE } from "@/lib/format";
import { mutedText, secondaryButton } from "@/components/ui";

type Language = "sl" | "en";

const copy = {
  sl: {
    previousWeek: "Prejšnji teden",
    nextWeek: "Naslednji teden",
    pending: "Čaka na potrditev",
    confirmed: "Potrjeno",
    reschedule: "Predlagan nov termin",
    dayAppointments: "Termini izbranega dne",
    empty: "Ni terminov.",
    clockChange: "Ob spremembi ure preverite časovni odmik pri posameznem terminu.",
  },
  en: {
    previousWeek: "Previous week",
    nextWeek: "Next week",
    pending: "Awaiting approval",
    confirmed: "Confirmed",
    reschedule: "Proposed reschedule",
    dayAppointments: "Appointments on the selected day",
    empty: "No appointments.",
    clockChange: "On clock-change days, check the time offset shown for each appointment.",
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
  language,
  onWeekChange,
  onDayChange,
  onBookingSelect,
}: {
  bookings: AdminBooking[];
  week: string;
  selectedDay: string;
  selectedBookingId: string | null;
  language: Language;
  onWeekChange: (offset: number) => void;
  onDayChange: (date: string) => void;
  onBookingSelect: (id: string) => void;
}) {
  const t = copy[language];
  const days = useMemo(() => weekDays(week), [week]);
  const events = useMemo(() => calendarEvents(bookings), [bookings]);
  const daySegments = useMemo(
    () => days.map((date) => segmentsForDay(events, date)),
    [days, events],
  );
  const hours = calendarHours(daySegments.flat());
  const totalHeight = (hours.end - hours.start) * pixelsPerHour;
  const selectedIndex = Math.max(0, days.indexOf(selectedDay));
  const selectedSegments = daySegments[selectedIndex];
  const agenda = selectedSegments.filter(
    (segment, index) => selectedSegments.findIndex((other) => other.key === segment.key) === index,
  );
  const showClockChange = daySegments.flat().some((segment) => segment.clockChange);

  function eventLabel(segment: (typeof selectedSegments)[number]) {
    return `${segment.title}, ${segment.service}, ${t[segment.kind]}, ${formatSalonDateTime(segment.startsAt, language)}–${timeLabel(segment.endsAt, language, segment.clockChange)}${segment.clockChange ? ` (${timeLabel(segment.startsAt, language, true)})` : ""}`;
  }

  const daySelector = (
    <div className="grid grid-cols-7 gap-1" aria-label={t.dayAppointments}>
      {days.map((date) => (
        <button type="button" className="grid min-h-14 min-w-0 place-items-center border-b-2 border-transparent px-0.5 py-1 text-[10px] text-[#5c6e65] aria-pressed:border-[#84a18e] aria-pressed:bg-[#e3efe3] aria-pressed:text-[#245a48]" key={date} aria-pressed={date === selectedDay} onClick={() => onDayChange(date)}>
          <span>{dayLabel(date, language, { weekday: "short" })}</span>
          <strong className="text-[14px] font-semibold">{dayLabel(date, language, { day: "numeric" })}</strong>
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
      <div className="mb-4 flex items-center justify-between gap-2">
        <button type="button" className={`${secondaryButton} !w-11 !px-0 !text-[22px]`} aria-label={t.previousWeek} onClick={() => onWeekChange(-1)}>‹</button>
        <strong className="text-center text-[13px] text-[#25332e]">{dayLabel(days[0], language, { day: "numeric", month: "short" })} – {dayLabel(days[6], language, { day: "numeric", month: "short", year: "numeric" })}</strong>
        <button type="button" className={`${secondaryButton} !w-11 !px-0 !text-[22px]`} aria-label={t.nextWeek} onClick={() => onWeekChange(1)}>›</button>
      </div>
      <div className="md:hidden">{daySelector}</div>
      <div className="hidden overflow-x-auto border border-[#e5e5d9] md:block">
        <div className="min-w-[660px]">
          <div className="grid grid-cols-[48px_minmax(0,1fr)] border-b border-[#e5e5d9]">
            <div />
            {daySelector}
          </div>
          <div>
            <div className="grid grid-cols-[48px_repeat(7,minmax(0,1fr))] py-2" style={{ height: totalHeight + 16 }}>
              <div className="relative h-full min-w-0" aria-hidden="true">
                {Array.from({ length: hours.end - hours.start + 1 }, (_, index) => (
                  <span className="absolute right-2 -translate-y-1/2 text-[10px] text-[#5c6e65]" key={index} style={{ top: index * pixelsPerHour }}>{String(hours.start + index).padStart(2, "0")}:00</span>
                ))}
              </div>
              {days.map((date, index) => (
                <div className={`relative h-full min-w-0 border-l border-[#e5e5d9] bg-[repeating-linear-gradient(to_bottom,transparent_0_9px,#f0f0e8_9px_10px,transparent_10px_19px,#f0f0e8_19px_20px,transparent_20px_29px,#f0f0e8_29px_30px,transparent_30px_39px,#e5e5d9_39px_40px)] ${date === selectedDay ? "bg-[#f1f7ed]" : index === 0 || index === 6 ? "bg-[#faf9f5]" : "bg-white"}`} key={date}>
                  {daySegments[index].map((segment) => (
                    <button type="button" className={`absolute z-[1] min-h-0 overflow-hidden border border-l-[3px] px-1 py-px text-left text-[10px] leading-3 aria-pressed:z-[2] aria-pressed:outline-2 aria-pressed:outline-solid aria-pressed:outline-[#285c4b] aria-pressed:outline-offset-[-2px] ${kindStyle[segment.kind]}`} key={segment.segmentKey} aria-label={eventLabel(segment)} aria-pressed={selectedBookingId === segment.bookingId} title={eventLabel(segment)} onClick={() => onBookingSelect(segment.bookingId)} style={{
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
      <div className="mt-4 hidden flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5c6e65] md:flex">
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#5f9273]" />{t.confirmed}</span>
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#d49a3d]" />{t.pending}</span>
        <span><span className="mr-1 inline-block size-2 rounded-sm bg-[#9d83cf]" />{t.reschedule}</span>
      </div>
      {showClockChange && <p className="mt-3 text-[12px] leading-relaxed text-[#5c6e65]">{t.clockChange}</p>}
      <section className="mt-4 md:hidden" aria-label={t.dayAppointments}>
        <h2 className="mb-3 text-[13px] font-semibold text-[#52635b]">{dayLabel(days[selectedIndex], language, { weekday: "long", day: "numeric", month: "long" })} · {agenda.length}</h2>
        <div className="grid gap-2">
          {agenda.length ? agenda.map((segment) => (
            <button type="button" className={`min-h-14 min-w-0 border border-l-[3px] p-3 text-left aria-pressed:outline-2 aria-pressed:outline-solid aria-pressed:outline-[#285c4b] ${kindStyle[segment.kind]}`} key={segment.key} aria-label={eventLabel(segment)} aria-pressed={selectedBookingId === segment.bookingId} onClick={() => onBookingSelect(segment.bookingId)}>
              <strong className="block break-words text-[13px]">{segment.title} · {segment.service}</strong>
              <span className="mt-1 block text-[12px]">{timeLabel(segment.startsAt, language, segment.clockChange)}–{timeLabel(segment.endsAt, language, segment.clockChange)} · {t[segment.kind]}</span>
            </button>
          )) : <p className={mutedText}>{t.empty}</p>}
        </div>
      </section>
    </div>
  );
}
