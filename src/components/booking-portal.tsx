"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAuthSessionMissingError, type User } from "@supabase/supabase-js";

import { getAdminNavigationUserId } from "@/app/actions/admin";
import {
  cancelBooking,
  requestBooking,
  requestReschedule,
} from "@/app/actions/booking";
import type { BookingView } from "@/lib/database.types";
import { formatSalonDateTime } from "@/lib/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import AvailabilityPicker, { type Slot } from "@/components/availability-picker";
import { Toast, useToast } from "@/components/toast";
import { AppHeader, confirmedBadgeColors, LanguageSwitch, mutedText, NavIcon, pageWidth, panelClass, primaryButton, secondaryButton, type Language } from "@/components/ui";

type Service = { id: string; name: string; duration_minutes: number };

const serviceNames: Record<string, { sl: string; en: string }> = {
  "fast-fade": { sl: "Fast fade", en: "Fast fade" },
  sisanje: { sl: "Šišanje", en: "Haircut" },
  "sisanje-brada": { sl: "Šišanje + brada", en: "Haircut + beard" },
};

const defaultServices: Service[] = [
  { id: "fast-fade", name: "Fast fade", duration_minutes: 30 },
  { id: "sisanje", name: "Šišanje", duration_minutes: 60 },
  { id: "sisanje-brada", name: "Šišanje + brada", duration_minutes: 75 },
];

const copy = {
  sl: {
    navBook: "Rezerviraj",
    navAccount: "Moji termini",
    signIn: "Prijava z Googlom",
    signOut: "Odjava",
    serviceLabel: "Izberite storitev",
    timeLabel: "Prosti termini",
    loading: "Preverjanje prostih terminov …",
    setup: "Spletne rezervacije še niso povezane. Za uporabo nastavite Supabase URL in anon ključ.",
    summary: "Vaša rezervacija",
    service: "Storitev",
    date: "Datum in ura",
    duration: "Trajanje",
    request: "Pošlji zahtevo",
    signInToBook: "Nadaljujte z Googlom",
    approval: "Termin je potrjen, ko ga brivec sprejme.",
    cancelRule: "Spremembe in odpovedi so možne do 2 uri pred terminom.",
    waiting: "Prijavljanje …",
    bookingSuccess: "Zahteva je poslana. Brivec jo mora še potrditi.",
    pendingLimit: "Na potrditev lahko čaka samo ena zahteva za rezervacijo.",
    confirmedLimit: "Že imate potrjen termin. Novega lahko rezervirate po obisku ali odpovedi.",
    rescheduleSuccess: "Predlog za nov termin je poslan brivcu.",
    cancelSuccess: "Termin je odpovedan.",
    accountEmpty: "Za ta račun še ni rezervacij.",
    accountSignIn: "Za ogled svojih terminov se prijavite z Googlom.",
    loadingBookings: "Nalaganje terminov …",
    pending: "Čaka na potrditev",
    confirmed: "Potrjeno",
    cancelled: "Odpovedano",
    declined: "Zavrnjeno",
    pendingReschedule: "Zahtevana nova ura",
    reschedule: "Predlagaj drug termin",
    sendReschedule: "Pošlji predlog",
    cancel: "Odpovej",
    adminHint: "Admin",
    back: "Nazaj",
    next: "Naprej",
    step: "Korak",
    review: "Pregled",
    selectTime: "Izberi termin",
    noTime: "Še ni izbran",
  },
  en: {
    navBook: "Book a visit",
    navAccount: "My bookings",
    signIn: "Sign in with Google",
    signOut: "Sign out",
    serviceLabel: "Choose a service",
    timeLabel: "Available times",
    loading: "Checking available times …",
    setup: "Online booking is not connected yet. Configure the Supabase URL and anon key to enable it.",
    summary: "Your appointment",
    service: "Service",
    date: "Date and time",
    duration: "Duration",
    request: "Request booking",
    signInToBook: "Continue with Google",
    approval: "Your appointment is confirmed after the barber accepts it.",
    cancelRule: "Changes and cancellations are available until 2 hours before.",
    waiting: "Signing in …",
    bookingSuccess: "Request sent. The barber still needs to accept it.",
    pendingLimit: "Only one booking request can await approval at a time.",
    confirmedLimit: "You already have a confirmed appointment. You can book another after your visit or cancellation.",
    rescheduleSuccess: "Your new-time request has been sent to the barber.",
    cancelSuccess: "Your appointment has been cancelled.",
    accountEmpty: "There are no bookings for this account yet.",
    accountSignIn: "Sign in with Google to see your bookings.",
    loadingBookings: "Loading bookings …",
    pending: "Awaiting approval",
    confirmed: "Confirmed",
    cancelled: "Cancelled",
    declined: "Declined",
    pendingReschedule: "New time requested",
    reschedule: "Request a new time",
    sendReschedule: "Send request",
    cancel: "Cancel",
    adminHint: "Admin",
    back: "Back",
    next: "Next",
    step: "Step",
    review: "Review",
    selectTime: "Choose a time",
    noTime: "Not selected",
  },
} as const;

function serviceTitle(service: Service, language: Language) {
  return serviceNames[service.id]?.[language] ?? service.name;
}

function durationLabel(minutes: number, language: Language) {
  if (language === "sl") {
    if (minutes === 60) return "1 ura";
    if (minutes === 75) return "1 ura 15 min";
    return `${minutes} min`;
  }
  if (minutes === 60) return "1 hour";
  if (minutes === 75) return "1 hr 15 min";
  return `${minutes} min`;
}

export default function BookingPortal() {
  const [language, setLanguage] = useState<Language>("sl");
  const [user, setUser] = useState<User | null>(null);
  const [adminUserId, setAdminUserId] = useState<string | null>(null);
  const [services, setServices] = useState(defaultServices);
  const [selectedServiceId, setSelectedServiceId] = useState("fast-fade");
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [bookings, setBookings] = useState<BookingView[]>([]);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { notice, showToast, clearToast } = useToast();
  const currentUserId = useRef<string | null>(null);
  const bookingRequest = useRef(0);

  const t = copy[language];
  const configured = isSupabaseConfigured();
  const userId = user?.id;
  const selectedService = useMemo(
    () => services.find((service) => service.id === selectedServiceId) ?? services[0],
    [selectedServiceId, services],
  );
  const pendingBooking = bookings.some((booking) => booking.status === "pending");
  const confirmedBooking = bookings.some((booking) => booking.status === "confirmed");
  const bookingFormDisabled = Boolean(user && (loadingBookings || pendingBooking || confirmedBooking));
  const showBookingSection = !user || loadingBookings || bookings.length > 0;

  const updateUser = useCallback((nextUser: User | null) => {
    const nextId = nextUser?.id ?? null;
    if (currentUserId.current !== nextId) {
      currentUserId.current = nextId;
      bookingRequest.current += 1;
      setBookings([]);
      setLoadingBookings(Boolean(nextId));
      setAdminUserId(null);
      clearToast();
    }
    setUser(nextUser);
  }, [clearToast]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    void getAdminNavigationUserId().then((result) => {
      if (!active) return;
      if (result.ok) setAdminUserId(result.userId);
      else showToast(result.error, true);
    }).catch((error: unknown) => {
      if (active) showToast(error instanceof Error ? error.message : "Could not verify admin access.", true);
    });
    return () => { active = false; };
  }, [showToast, user]);
  const loadBookings = useCallback(async (silent = false) => {
    if (!configured || !userId || currentUserId.current !== userId) return;
    const requestId = ++bookingRequest.current;
    if (!silent) setLoadingBookings(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("get_my_bookings");
      if (requestId !== bookingRequest.current) return;
      if (error) {
        showToast(error.message, true);
        return;
      }
      setBookings(data ?? []);
    } catch (error) {
      if (requestId === bookingRequest.current) {
        showToast(error instanceof Error ? error.message : "Could not load bookings.", true);
      }
    } finally {
      if (requestId === bookingRequest.current) setLoadingBookings(false);
    }
  }, [configured, showToast, userId]);

  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => void loadBookings(), 0);
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadBookings(true);
    }, 30_000);
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void loadBookings(true);
    };
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", refreshVisible);
      bookingRequest.current += 1;
    };
  }, [loadBookings, userId]);

  useEffect(() => {
    const authError = new URLSearchParams(window.location.search).get("auth");
    if (authError === "failed") {
      void Promise.resolve().then(() => {
        showToast("Google sign-in did not complete. Please try again.", true);
      });
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (!configured) return;
    const supabase = createSupabaseBrowserClient();
    void supabase.auth.getUser().then(({ data, error }) => {
      if (error && !isAuthSessionMissingError(error)) showToast(error.message, true);
      updateUser(data.user);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      updateUser(session?.user ?? null);
    });
    void supabase
      .from("services")
      .select("id, name, duration_minutes")
      .eq("is_active", true)
      .then(({ data, error }) => {
        if (error) {
          showToast(error.message, true);
          return;
        }
        if (data?.length) setServices(data);
      });

    return () => subscription.unsubscribe();
  }, [configured, showToast, updateUser]);

  async function signIn() {
    if (!configured) {
      showToast(t.setup, true);
      return;
    }
    setSubmitting(true);
    const { error } = await createSupabaseBrowserClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    setSubmitting(false);
    if (error) showToast(error.message, true);
  }

  async function signOut() {
    const { error } = await createSupabaseBrowserClient().auth.signOut();
    if (error) {
      showToast(error.message, true);
      return;
    }
    updateUser(null);
    clearToast();
  }

  async function submitBooking() {
    if (!selectedService || !selectedSlot) return;
    if (!user) {
      await signIn();
      return;
    }
    setSubmitting(true);
    const result = await requestBooking({
      serviceId: selectedService.id,
      startsAt: selectedSlot.starts_at,
    });
    setSubmitting(false);
    showToast(
      result.ok ? t.bookingSuccess : result.code === "pending_booking_exists" ? t.pendingLimit : result.code === "confirmed_booking_exists" ? t.confirmedLimit : result.error,
      !result.ok,
    );
    if (result.ok) {
      setStep(0);
      setSelectedSlot(null);
      document.getElementById("my-bookings")?.scrollIntoView({ block: "start" });
      await loadBookings();
    }
  }

  async function submitReschedule(bookingId: string, slot: Slot) {
    setSubmitting(true);
    const result = await requestReschedule({
      bookingId,
      startsAt: slot.starts_at,
    });
    setSubmitting(false);
    showToast(result.ok ? t.rescheduleSuccess : result.error, !result.ok);
    if (result.ok) await loadBookings();
  }

  async function submitCancellation(bookingId: string) {
    setSubmitting(true);
    const result = await cancelBooking(bookingId);
    setSubmitting(false);
    showToast(result.ok ? t.cancelSuccess : result.error, !result.ok);
    if (result.ok) await loadBookings();
  }

  const customerNavigation = (
    <nav aria-label={language === "sl" ? "Navigacija stranke" : "Customer navigation"} className="fixed inset-x-0 bottom-0 z-30 flex gap-1 border-t border-[#e5e5d9] bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
      {([
        { target: "#book", label: t.navBook, icon: "calendar" as const },
        { target: "#my-bookings", label: t.navAccount, icon: "bookings" as const },
      ]).filter((item) => item.target !== "#my-bookings" || showBookingSection).map((item) => (
        <a key={item.target} href={item.target} className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium text-[#5c6e65] hover:bg-[#e5f0e8]">
          <NavIcon icon={item.icon} /><span>{item.label}</span>
        </a>
      ))}
    </nav>
  );
  const review = (
    <>
      <div className="space-y-0 text-[13px]">
        <div className="flex justify-between gap-3 border-b border-[#e7e8dd] py-3"><span className="text-[#5c6e65]">{t.service}</span><strong className="text-right">{selectedService ? serviceTitle(selectedService, language) : "—"}</strong></div>
        <div className="flex justify-between gap-3 border-b border-[#e7e8dd] py-3"><span className="text-[#5c6e65]">{t.duration}</span><strong className="text-right">{selectedService ? durationLabel(selectedService.duration_minutes, language) : "—"}</strong></div>
        <div className="flex justify-between gap-3 border-b border-[#e7e8dd] py-3"><span className="text-[#5c6e65]">{t.date}</span><strong className="text-right">{selectedSlot ? formatSalonDateTime(selectedSlot.starts_at, language) : t.noTime}</strong></div>
      </div>
      <p className="mt-4 text-[12px] leading-relaxed text-[#5c6e65]">{t.approval}</p>
      <p className="mt-2 text-[12px] leading-relaxed text-[#5c6e65]">{t.cancelRule}</p>
    </>
  );

  return (
    <main className="min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0" lang={language}>
      <Toast notice={notice} />
      <AppHeader>
        {user?.id === adminUserId && <Link className={secondaryButton} href="/admin">{t.adminHint}</Link>}
        <LanguageSwitch language={language} onChange={setLanguage} />
        {user ? (
          <button type="button" className={secondaryButton} onClick={signOut}>{t.signOut}</button>
        ) : (
          <button type="button" className={secondaryButton} onClick={signIn} disabled={submitting}>{t.signIn}</button>
        )}
      </AppHeader>

      <div className={`${pageWidth} my-6 sm:my-8`}>
          <div className={`grid items-start gap-5 ${showBookingSection ? "lg:grid-cols-[minmax(0,1.35fr)_minmax(240px,0.65fr)]" : ""}`}>
            <section id="book" className={`${panelClass} scroll-mt-4`} aria-labelledby="booking-heading">
              <p className="flex items-center gap-2 text-[11px] font-bold tracking-[0.14em] text-[#96563f] uppercase"><span aria-hidden="true" className="h-px w-6 bg-[#c97e61]" />{t.navBook}</p>
              <ol className="my-4 flex flex-wrap items-center gap-2 text-[11px] text-[#5c6e65]" aria-label={`${t.step} ${step + 1} / 3`}>
                {[t.service, t.timeLabel, t.review].map((label, index) => (
                  <li key={label} className="flex items-center gap-2">
                    {index > 0 && <span className="h-px w-3 bg-[#d8ddd2]" aria-hidden="true" />}
                    <span className={`grid size-7 place-items-center rounded-[7px] border ${step === index ? "border-[#285c4b] bg-[#285c4b] text-white" : "border-[#d8ddd2] text-[#5c6e65]"}`} aria-current={step === index ? "step" : undefined}>{index + 1}</span>
                    <span className="hidden sm:inline">{label}</span>
                  </li>
                ))}
              </ol>
              <h1 id="booking-heading" className="mb-6 font-['Georgia',serif] text-[29px] font-normal tracking-[-0.04em] text-[#25332e] sm:text-[34px]" aria-live="polite">{step === 0 ? t.serviceLabel : step === 1 ? t.timeLabel : t.review}</h1>

              {user && (pendingBooking || confirmedBooking) && (
                <p id="booking-form-restriction" className="mb-4 text-[13px] text-[#80510f]" role="status">{pendingBooking ? t.pendingLimit : t.confirmedLimit}</p>
              )}
              <fieldset disabled={bookingFormDisabled} aria-describedby={user && (pendingBooking || confirmedBooking) ? "booking-form-restriction" : undefined} className="min-w-0">
                {step === 0 && (
                  <div className={`grid gap-2 ${showBookingSection ? "" : "sm:grid-cols-3"}`}>
                    {services.map((service, index) => (
                      <button type="button" className={`flex min-h-[78px] items-center justify-between gap-3 border border-[#e5e5d9] bg-[#fbfaf6] p-4 text-left transition-colors hover:not-disabled:border-[#9aafa0] aria-pressed:border-[#84a18e] aria-pressed:bg-[#edf4e9] ${showBookingSection ? "" : "sm:min-h-36 sm:flex-col sm:items-start"}`} key={service.id} aria-pressed={selectedServiceId === service.id} onClick={() => {
                        if (selectedServiceId === service.id) return;
                        setSelectedServiceId(service.id);
                        setSelectedSlot(null);
                      }}>
                        <span className="flex min-w-0 items-center gap-3.5"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center bg-white font-['Georgia',serif] text-[14px] text-[#a66a50]">{String(index + 1).padStart(2, "0")}</span><span className="min-w-0"><strong className="block text-[14px] text-[#25332e]">{serviceTitle(service, language)}</strong><span className="mt-1 block text-[12px] text-[#5c6e65]">{durationLabel(service.duration_minutes, language)}</span></span></span>
                        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border border-[#9eafa5] text-[13px] text-[#285c4b]">{selectedServiceId === service.id ? "✓" : ""}</span>
                      </button>
                    ))}
                  </div>
                )}
                {step <= 1 && (
                  configured && selectedService ? (
                    <div hidden={step !== 1}>
                      <AvailabilityPicker key={selectedService.id} dateInputId="booking-availability-date" serviceId={selectedService.id} language={language} selectedSlot={selectedSlot} onSelect={setSelectedSlot} onLoadingChange={setAvailabilityLoading} active={step === 1 && !bookingFormDisabled} />
                    </div>
                  ) : step === 1 ? <div className="border border-dashed border-[#c9cdbf] p-4 text-[13px] text-[#5c6e65]">{t.setup}</div> : null
                )}
                {step === 2 && review}
                <div className="mt-6 flex justify-between gap-3 [&>button:last-child]:ml-auto">
                  {step > 0 && <button className={secondaryButton} type="button" onClick={() => { if (step === 2) setAvailabilityLoading(true); setStep(step === 2 ? 1 : 0); }}>{t.back}</button>}
                  {step < 2 ? (
                    <button className={primaryButton} type="button" disabled={step === 1 && (!selectedSlot || availabilityLoading)} onClick={() => setStep(step === 0 ? 1 : 2)}>{step === 0 ? t.selectTime : t.next} <span aria-hidden="true">→</span></button>
                  ) : (
                    <button className={primaryButton} type="button" disabled={!configured || !selectedSlot || submitting} onClick={submitBooking}>{submitting ? t.waiting : user ? t.request : t.signInToBook}</button>
                  )}
                </div>
              </fieldset>
            </section>
            {showBookingSection && <section id="my-bookings" className={`${panelClass} min-w-0 scroll-mt-4`} aria-labelledby="account-heading">
                <h2 id="account-heading" className="mb-4 font-['Georgia',serif] text-[22px] tracking-[-0.03em] text-[#25332e]">{t.summary}</h2>
                {!user ? (
                  <>
                    <p className={mutedText}>{t.accountSignIn}</p>
                    <button type="button" className={`${secondaryButton} mt-4`} onClick={signIn} disabled={submitting}>{t.signIn}</button>
                  </>
                ) : loadingBookings ? <p className={mutedText} role="status">{t.loadingBookings}</p> : bookings.length ? (
                  <CustomerBookingRow key={bookings[0].booking_id} booking={bookings[0]} language={language} onReschedule={submitReschedule} onCancel={submitCancellation} busy={submitting} />
                ) : <p className={mutedText}>{t.accountEmpty}</p>}
              </section>}
          </div>
      </div>
      {customerNavigation}
    </main>
  );
}

function CustomerBookingRow({
  booking,
  language,
  onReschedule,
  onCancel,
  busy,
}: {
  booking: BookingView;
  language: Language;
  onReschedule: (bookingId: string, slot: Slot) => Promise<void>;
  onCancel: (bookingId: string) => Promise<void>;
  busy: boolean;
}) {
  const t = copy[language];
  const [rescheduling, setRescheduling] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const statusText = t[booking.status];
  const statusStyle = booking.status === "confirmed"
    ? confirmedBadgeColors
    : booking.status === "pending"
      ? "bg-[#fff0d6] text-[#80510f]"
      : "bg-[#fee2e2] text-[#991b1b]";

  if (rescheduling && booking.status === "confirmed" && !booking.pending_reschedule_starts_at) {
    return (
      <div className="grid gap-2">
        <AvailabilityPicker dateInputId={`reschedule-availability-date-${booking.booking_id}`} serviceId={booking.service_id} language={language} selectedSlot={selectedSlot} onSelect={setSelectedSlot} onLoadingChange={setAvailabilityLoading} />
        <div className="mt-4 flex justify-between gap-3">
          <button type="button" className={secondaryButton} onClick={() => setRescheduling(false)}>{t.back}</button>
          <button type="button" className={primaryButton} disabled={busy || availabilityLoading || !selectedSlot} onClick={() => { if (selectedSlot) void onReschedule(booking.booking_id, selectedSlot); }}>{t.sendReschedule}</button>
        </div>
      </div>
    );
  }

  return (
    <article className="border border-[#e5e5d9] bg-[#fbfaf6] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-[#5c6e65]">{t.service}</p>
          <h3 className="mt-1 text-[16px] font-semibold text-[#25332e]">{serviceTitle({ id: booking.service_id, name: booking.service_name, duration_minutes: booking.duration_minutes }, language)}</h3>
        </div>
        <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold ${statusStyle}`}>{statusText}</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[#e7e8dd] pt-4 text-[13px]">
        <div className="min-w-0"><dt className="text-[11px] text-[#5c6e65]">{t.date}</dt><dd className="mt-1 font-semibold text-[#34453f]">{formatSalonDateTime(booking.starts_at, language)}</dd></div>
        <div className="min-w-0"><dt className="text-[11px] text-[#5c6e65]">{t.duration}</dt><dd className="mt-1 font-semibold text-[#34453f]">{durationLabel(booking.duration_minutes, language)}</dd></div>
      </dl>
      {booking.pending_reschedule_starts_at && <p className="mt-3 text-[13px] text-[#5c6e65]">{t.pendingReschedule}: {formatSalonDateTime(booking.pending_reschedule_starts_at, language)}</p>}
      {(booking.status === "pending" || booking.status === "confirmed") && (
        <div className="mt-3 -mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[#e7e8dd] pt-1">
          {booking.status === "confirmed" && !booking.pending_reschedule_starts_at && (
            <button type="button" className="inline-flex min-h-11 items-center gap-1.5 px-1 text-left text-[12px] font-semibold text-[#285c4b] hover:not-disabled:text-[#183e31] hover:not-disabled:underline" onClick={() => { setRescheduling(true); setAvailabilityLoading(true); setSelectedSlot(null); }}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-3.5 shrink-0"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" /></svg>
              {t.reschedule}
            </button>
          )}
          <button type="button" className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[12px] font-semibold text-[#a13c3c] hover:not-disabled:text-[#7f2424] hover:not-disabled:underline" disabled={busy} onClick={() => void onCancel(booking.booking_id)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-3.5 shrink-0"><path d="m6 6 12 12M18 6 6 18" /></svg>
            {t.cancel}
          </button>
        </div>
      )}
    </article>
  );
}
