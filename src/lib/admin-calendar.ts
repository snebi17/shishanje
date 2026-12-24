import { addCalendarDays } from "./availability-search.ts";
import { localDateTimeInSalon } from "./format.ts";
import type { AdminBooking } from "./admin-types.ts";

export type CalendarEvent = {
  key: string;
  bookingId: string;
  title: string;
  service: string;
  startsAt: string;
  endsAt: string;
  kind: "confirmed" | "pending" | "reschedule";
};

export type CalendarSegment = CalendarEvent & {
  segmentKey: string;
  segmentStartsAt: string;
  topMinutes: number;
  durationMinutes: number;
  lane: number;
  lanes: number;
  clockChange: boolean;
};

export function weekStart(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addCalendarDays(date, -((day + 6) % 7));
}

export function weekDays(monday: string) {
  return Array.from({ length: 7 }, (_, index) => addCalendarDays(monday, index));
}

export function calendarEvents(bookings: AdminBooking[]): CalendarEvent[] {
  return bookings.flatMap((booking) => {
    if (booking.status === "cancelled") return [];
    const event: CalendarEvent = {
      key: booking.id,
      bookingId: booking.id,
      title: booking.customer_name,
      service: booking.service_name,
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      kind: booking.status,
    };
    if (!booking.pending_reschedule) return [event];
    return [event, {
      ...event,
      key: booking.pending_reschedule.id,
      startsAt: booking.pending_reschedule.starts_at,
      endsAt: booking.pending_reschedule.ends_at,
      kind: "reschedule",
    }];
  });
}

function salonMidnight(date: string) {
  const target = Date.parse(`${date}T00:00:00Z`);
  let instant = target;
  for (let index = 0; index < 3; index += 1) {
    const observed = Date.parse(`${localDateTimeInSalon(new Date(instant).toISOString())}:00Z`);
    const adjustment = target - observed;
    if (!adjustment) return instant;
    instant += adjustment;
  }
  throw new Error("Could not determine the salon day boundary.");
}

function minuteOfDay(instant: number) {
  const local = localDateTimeInSalon(new Date(instant).toISOString());
  return Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
}

function offsetAt(instant: number) {
  const local = localDateTimeInSalon(new Date(instant).toISOString());
  return Date.parse(`${local}:00Z`) - instant;
}

function clockTransition(dayStart: number, dayEnd: number) {
  if (dayEnd - dayStart === 24 * 60 * 60_000) return null;
  const initialOffset = offsetAt(dayStart);
  let low = 0;
  let high = (dayEnd - dayStart) / 60_000;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offsetAt(dayStart + middle * 60_000) === initialOffset) low = middle + 1;
    else high = middle;
  }
  return dayStart + low * 60_000;
}

export function segmentsForDay(events: CalendarEvent[], date: string): CalendarSegment[] {
  const dayStart = salonMidnight(date);
  const dayEnd = salonMidnight(addCalendarDays(date, 1));
  const changeDay = dayEnd - dayStart !== 24 * 60 * 60_000;
  const transition = clockTransition(dayStart, dayEnd);
  const segments: CalendarSegment[] = [];

  for (const event of events) {
    const start = Date.parse(event.startsAt);
    const end = Date.parse(event.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("An appointment has invalid times.");
    }
    const clippedStart = Math.max(start, dayStart);
    const clippedEnd = Math.min(end, dayEnd);
    if (clippedStart >= clippedEnd) continue;

    const boundaries = transition && clippedStart < transition && clippedEnd > transition
      ? [clippedStart, transition, clippedEnd]
      : [clippedStart, clippedEnd];
    for (let index = 0; index < boundaries.length - 1; index += 1) {
      const segmentStart = boundaries[index];
      const topMinutes = segmentStart === dayStart ? 0 : minuteOfDay(segmentStart);
      segments.push({
        ...event,
        segmentKey: `${event.key}-${index}`,
        segmentStartsAt: new Date(segmentStart).toISOString(),
        topMinutes,
        durationMinutes: (boundaries[index + 1] - segmentStart) / 60_000,
        lane: 0,
        lanes: 1,
        clockChange: changeDay && topMinutes < 240,
      });
    }
  }

  segments.sort((a, b) => a.topMinutes - b.topMinutes || a.key.localeCompare(b.key));
  let group: CalendarSegment[] = [];
  let groupEnd = -1;
  const finishGroup = () => {
    const laneEnds: number[] = [];
    for (const segment of group) {
      let lane = laneEnds.findIndex((end) => end <= segment.topMinutes);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = segment.topMinutes + segment.durationMinutes;
      segment.lane = lane;
    }
    for (const segment of group) segment.lanes = laneEnds.length;
  };
  for (const segment of segments) {
    if (segment.topMinutes >= groupEnd && group.length) {
      finishGroup();
      group = [];
      groupEnd = -1;
    }
    group.push(segment);
    groupEnd = Math.max(groupEnd, segment.topMinutes + segment.durationMinutes);
  }
  finishGroup();
  return segments;
}

export function calendarHours(segments: CalendarSegment[]) {
  return {
    start: Math.max(0, Math.min(10, ...segments.map((segment) => Math.floor(segment.topMinutes / 60)))),
    end: Math.min(24, Math.max(20, ...segments.map((segment) =>
      Math.ceil((segment.topMinutes + segment.durationMinutes) / 60),
    ))),
  };
}
