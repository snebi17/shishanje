export function calendarDateInTimeZone(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function addCalendarDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  const result = value.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) {
    throw new Error("The date is outside the supported range.");
  }
  return result;
}

export function shiftCalendarMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function calendarMonthDays(month: string) {
  const firstDay = new Date(`${month}-01T12:00:00Z`);
  const leadingDays = (firstDay.getUTCDay() + 6) % 7;
  const days: string[] = [];
  const date = new Date(firstDay);
  while (date.getUTCMonth() === firstDay.getUTCMonth()) {
    days.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return { leadingDays, days };
}

export async function findFirstAvailableDay<T>(
  firstDate: string,
  getAvailableDay: (date: string, days: number) => Promise<{ date: string; slots: T[] } | null>,
  signal: AbortSignal,
) {
  const batchDays = 14;
  let date = firstDate;
  for (;;) {
    signal.throwIfAborted();
    const result = await getAvailableDay(date, batchDays);
    signal.throwIfAborted();
    if (result) return result;
    date = addCalendarDays(date, batchDays);
  }
}
