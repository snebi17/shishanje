import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export function normalizePhoneNumber(value: string): string | null {
  const normalized = value.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? normalized : null;
}

export function normalizeBookingPhoneNumber(value: string, country: CountryCode = "SI"): string | null {
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;
  const parsed = parsePhoneNumberFromString(compact, { defaultCountry: country, extract: false });
  return parsed?.isPossible() ? parsed.number : null;
}
