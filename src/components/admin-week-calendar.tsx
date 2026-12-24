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

const pixelsPerHour = 56;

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

  return (
    <div className="week-calendar">
      <div className="calendar-week-controls">
        <button type="button" className="button button-light" aria-label={t.previousWeek} onClick={() => onWeekChange(-1)}>‹</button>
        <strong>{dayLabel(days[0], language, { day: "numeric", month: "short" })} – {dayLabel(days[6], language, { day: "numeric", month: "short", year: "numeric" })}</strong>
        <button type="button" className="button button-light" aria-label={t.nextWeek} onClick={() => onWeekChange(1)}>›</button>
      </div>
      <div className="calendar-day-selector" aria-label={t.dayAppointments}>
        {days.map((date) => (
          <button type="button" key={date} aria-pressed={date === selectedDay} onClick={() => onDayChange(date)}>
            <span>{dayLabel(date, language, { weekday: "short" })}</span>
            <strong>{dayLabel(date, language, { day: "numeric" })}</strong>
          </button>
        ))}
      </div>
      <div className="calendar-scroll">
        <div className="calendar-grid" style={{ height: totalHeight + 16 }}>
          <div className="calendar-axis" aria-hidden="true">
            {Array.from({ length: hours.end - hours.start + 1 }, (_, index) => (
              <span key={index} style={{ top: index * pixelsPerHour }}>{String(hours.start + index).padStart(2, "0")}:00</span>
            ))}
          </div>
          {days.map((date, index) => (
            <div className="calendar-day-column" data-selected={date === selectedDay} key={date}>
              {daySegments[index].map((segment) => (
                <button
                  type="button"
                  className={`calendar-event ${segment.kind}`}
                  key={segment.segmentKey}
                  aria-label={eventLabel(segment)}
                  aria-pressed={selectedBookingId === segment.bookingId}
                  title={eventLabel(segment)}
                  onClick={() => onBookingSelect(segment.bookingId)}
                  style={{
                    top: (segment.topMinutes / 60 - hours.start) * pixelsPerHour,
                    height: segment.durationMinutes / 60 * pixelsPerHour,
                    left: `${segment.lane / segment.lanes * 100}%`,
                    width: `${100 / segment.lanes}%`,
                  }}
                >
                  <span>{timeLabel(segment.segmentStartsAt, language, segment.clockChange)} {segment.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
      {showClockChange && <p className="calendar-clock-note">{t.clockChange}</p>}
      <details className="calendar-agenda">
        <summary>{t.dayAppointments} ({agenda.length})</summary>
        <div>
          {agenda.length ? agenda.map((segment) => (
            <button type="button" key={segment.key} aria-pressed={selectedBookingId === segment.bookingId} onClick={() => onBookingSelect(segment.bookingId)}>
              <span>{timeLabel(segment.startsAt, language, segment.clockChange)}</span>
              <strong>{segment.title}</strong>
              <span>{t[segment.kind]}</span>
            </button>
          )) : <p className="loading">{t.empty}</p>}
        </div>
      </details>
    </div>
  );
}
