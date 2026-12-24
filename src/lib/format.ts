export const SALON_TIME_ZONE = "Europe/Ljubljana";

export function formatSalonDateTime(value: string, language: "sl" | "en") {
  return new Intl.DateTimeFormat(language === "sl" ? "sl-SI" : "en-GB", {
    timeZone: SALON_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function localDateTimeInSalon(isoValue: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: SALON_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(isoValue));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}
