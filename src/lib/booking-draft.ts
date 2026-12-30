export type BookingDraft = { serviceId: string; slot: { starts_at: string; ends_at: string }; savedAt: number };

export function parseBookingDraft(value: string, now: number): BookingDraft | null {
  let draft: unknown;
  try {
    draft = JSON.parse(value);
  } catch {
    return null;
  }
  if (!draft || typeof draft !== "object" || !("serviceId" in draft) || typeof draft.serviceId !== "string"
    || !draft.serviceId || !("savedAt" in draft) || typeof draft.savedAt !== "number"
    || !Number.isFinite(draft.savedAt) || draft.savedAt > now || now - draft.savedAt > 30 * 60_000
    || !("slot" in draft) || !draft.slot || typeof draft.slot !== "object"
    || !("starts_at" in draft.slot) || typeof draft.slot.starts_at !== "string"
    || !("ends_at" in draft.slot) || typeof draft.slot.ends_at !== "string") return null;

  const start = Date.parse(draft.slot.starts_at);
  const end = Date.parse(draft.slot.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= now || end <= start) return null;
  return { serviceId: draft.serviceId, savedAt: draft.savedAt, slot: { starts_at: draft.slot.starts_at, ends_at: draft.slot.ends_at } };
}
