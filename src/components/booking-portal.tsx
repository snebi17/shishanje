"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAuthSessionMissingError, type User } from "@supabase/supabase-js";
import { getCountries, getCountryCallingCode, type CountryCode } from "libphonenumber-js";

import { getAdminNavigationUserId } from "@/app/actions/admin";
import {
  cancelBooking,
  requestBooking,
  requestReschedule,
} from "@/app/actions/booking";
import type { BookingView } from "@/lib/database.types";
import { parseBookingDraft } from "@/lib/booking-draft";
import { formatSalonDate, formatSalonDateTime, formatSalonDateTimeRange, formatSalonTimeRange } from "@/lib/format";
import { normalizeBookingPhoneNumber } from "@/lib/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import AvailabilityPicker, { type Slot } from "@/components/availability-picker";
import BookingSelectionDetails from "@/components/booking-selection-details";
import { Toast, useToast } from "@/components/toast";
import { AppFooter, AppHeader, confirmedBadgeColors, dangerButton, GoogleSignInButton, HeaderAuthButton, mutedText, pageWidth, panelClass, primaryButton, RoleSwitch, secondaryButton, type Language } from "@/components/ui";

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
    signIn: "Prijava z Googlom",
    signInShort: "Prijava",
    signOut: "Odjava",
    serviceLabel: "Izberite storitev",
    timeLabel: "Prosti termini",
    timeStep: "Termin",
    serviceHelp: "Izberite storitev, nato pa še termin, ki vam ustreza.",
    timeHelp: "Izberite dan in prosto uro za obisk.",
    reviewHelp: "Preverite podatke in pošljite zahtevo za rezervacijo.",
    reviewHeading: "Pregled in potrditev",
    pendingReviewHelp: "Vaša zahteva čaka na potrditev brivca.",
    confirmedReviewHelp: "Vaš termin je potrjen.",
    bookingStatus: "Status rezervacije",
    pendingStatusDetail: "Zahteva je poslana in čaka na potrditev brivca.",
    confirmedStatusDetail: "Vaš obisk je potrjen. Se vidimo kmalu!",
    rescheduleStatusDetail: "Predlagani termin čaka na potrditev. Do odločitve velja trenutni termin.",
    loading: "Preverjanje prostih terminov …",
    setup: "Spletne rezervacije še niso povezane. Za uporabo nastavite Supabase URL in anon ključ.",
    summary: "Vaša rezervacija",
    selection: "Vaša izbira",
    service: "Storitev",
    date: "Datum in ura",
    reviewDate: "Datum",
    reviewTime: "Ura",
    change: "Spremeni",
    contactTitle: "Kontaktni podatki",
    phoneLabel: "Telefonska številka",
    countryCode: "Država in klicna številka",
    phoneHelp: "Za stik glede tega termina.",
    phoneInvalid: "Vnesite veljavno telefonsko številko za izbrano državo.",
    signInHeading: "Prijavite se za rezervacijo",
    signInHelp: "Za pošiljanje zahteve se prijavite z Googlom. Telefonsko številko boste vnesli pred potrditvijo.",
    signInHint: "Za nadaljevanje se prijavite z Googlom.",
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
    loadingBookings: "Nalaganje terminov …",
    pending: "Čaka na potrditev",
    confirmed: "Potrjeno",
    cancelled: "Odpovedano",
    declined: "Zavrnjeno",
    pendingReschedule: "Zahtevana nova ura",
    reschedule: "Predlagaj drug termin",
    sendReschedule: "Pošlji predlog",
    cancel: "Odpovej",
    adminHint: "Pogled brivca",
    back: "Nazaj",
    next: "Naprej",
    continue: "Nadaljuj",
    chooseTimeHint: "Izberite termin za nadaljevanje.",
    step: "Korak",
    review: "Pregled",
    selectTime: "Izberi termin",
    noTime: "Še ni izbran",
  },
  en: {
    navBook: "Book a visit",
    signIn: "Sign in with Google",
    signInShort: "Sign in",
    signOut: "Sign out",
    serviceLabel: "Choose a service",
    timeLabel: "Available times",
    timeStep: "Time",
    serviceHelp: "Choose a service, then find a time that works for you.",
    timeHelp: "Choose a day and an available time for your visit.",
    reviewHelp: "Check the details and send your booking request.",
    reviewHeading: "Review and confirm",
    pendingReviewHelp: "Your request is waiting for the barber's approval.",
    confirmedReviewHelp: "Your appointment is confirmed.",
    bookingStatus: "Booking status",
    pendingStatusDetail: "Your request has been sent and is waiting for the barber's approval.",
    confirmedStatusDetail: "Your visit is confirmed. See you soon!",
    rescheduleStatusDetail: "Your proposed time is awaiting approval. Your current appointment remains confirmed until then.",
    loading: "Checking available times …",
    setup: "Online booking is not connected yet. Configure the Supabase URL and anon key to enable it.",
    summary: "Your appointment",
    selection: "Your selection",
    service: "Service",
    date: "Date and time",
    reviewDate: "Date",
    reviewTime: "Time",
    change: "Change",
    contactTitle: "Contact details",
    phoneLabel: "Phone number",
    countryCode: "Country and calling code",
    phoneHelp: "For contact about this appointment.",
    phoneInvalid: "Enter a valid phone number for the selected country.",
    signInHeading: "Sign in to book",
    signInHelp: "Sign in with Google to request a booking. You will enter your phone number before confirming.",
    signInHint: "Sign in with Google to continue.",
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
    loadingBookings: "Loading bookings …",
    pending: "Awaiting approval",
    confirmed: "Confirmed",
    cancelled: "Cancelled",
    declined: "Declined",
    pendingReschedule: "New time requested",
    reschedule: "Request a new time",
    sendReschedule: "Send request",
    cancel: "Cancel",
    adminHint: "Barber view",
    back: "Back",
    next: "Next",
    continue: "Continue",
    chooseTimeHint: "Choose a time to continue.",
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

function ReviewIcon({ kind }: { kind: "date" | "time" | "service" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 size-5 shrink-0 text-ink-muted">
      {kind === "date" ? <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01" /></> :
        kind === "time" ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></> :
          <><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><path d="M8 7.5 20 19M8 16.5 20 5" /></>}
    </svg>
  );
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
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>("SI");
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
  const phoneCountries = useMemo(() => {
    const names = new Intl.DisplayNames([language], { type: "region" });
    return getCountries()
      .map((code) => ({ code, name: names.of(code) ?? code, callingCode: getCountryCallingCode(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, language));
  }, [language]);
  const normalizedPhone = normalizeBookingPhoneNumber(phoneNumber, phoneCountry);
  const pendingBooking = bookings.some((booking) => booking.status === "pending");
  const confirmedBooking = bookings.some((booking) => booking.status === "confirmed");
  const activeBooking = bookings.find((booking) => booking.status === "pending")
    ?? bookings.find((booking) => booking.status === "confirmed");
  const bookingFormDisabled = Boolean(user && (loadingBookings || pendingBooking || confirmedBooking));
  const displayStep = user && activeBooking ? 2 : step;

  const updateUser = useCallback((nextUser: User | null) => {
    const nextId = nextUser?.id ?? null;
    if (currentUserId.current !== nextId) {
      currentUserId.current = nextId;
      bookingRequest.current += 1;
      setBookings([]);
      setLoadingBookings(Boolean(nextId));
      setAdminUserId(null);
      setPhoneNumber("");
      setPhoneTouched(false);
      setPhoneCountry("SI");
      clearToast();
      if (nextId) {
        try {
          const stored = sessionStorage.getItem("booking-draft");
          if (stored) {
            sessionStorage.removeItem("booking-draft");
            const draft = parseBookingDraft(stored, Date.now());
            if (draft) {
              setSelectedServiceId(draft.serviceId);
              setSelectedSlot(draft.slot);
              setStep(2);
            } else {
              showToast("Your booking selection expired. Please choose a time again.", true);
            }
          }
        } catch {
          showToast("Could not restore your booking selection. Please choose a time again.", true);
        }
      }
    }
    setUser(nextUser);
  }, [clearToast, showToast]);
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
    if (!configured || !userId || currentUserId.current !== userId) return false;
    const requestId = ++bookingRequest.current;
    if (!silent) setLoadingBookings(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("get_my_bookings");
      if (requestId !== bookingRequest.current) return false;
      if (error) {
        showToast(error.message, true);
        return false;
      }
      setBookings(data ?? []);
      if (data?.some((booking) => booking.status === "pending" || booking.status === "confirmed")) {
        setStep(0);
        setSelectedSlot(null);
      }
      return true;
    } catch (error) {
      if (requestId === bookingRequest.current) {
        showToast(error instanceof Error ? error.message : "Could not load bookings.", true);
      }
      return false;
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
    if (step === 2 && selectedService && selectedSlot) {
      try {
        sessionStorage.setItem("booking-draft", JSON.stringify({
          serviceId: selectedService.id,
          slot: selectedSlot,
          savedAt: Date.now(),
        }));
      } catch {
        showToast("Could not save your booking selection. Sign in before choosing a time.", true);
        return;
      }
    }
    setSubmitting(true);
    const { error } = await createSupabaseBrowserClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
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
    if (!normalizedPhone) {
      setPhoneTouched(true);
      return;
    }
    setSubmitting(true);
    let result: Awaited<ReturnType<typeof requestBooking>>;
    try {
      result = await requestBooking({
        serviceId: selectedService.id,
        startsAt: selectedSlot.starts_at,
        phoneNumber: normalizedPhone,
      });
    } catch (error) {
      if (currentUserId.current === user.id) {
        showToast(error instanceof Error ? error.message : "Could not send your booking request.", true);
      }
      return;
    } finally {
      setSubmitting(false);
    }
    if (currentUserId.current !== user.id) return;
    showToast(
      result.ok ? t.bookingSuccess : result.code === "pending_booking_exists" ? t.pendingLimit : result.code === "confirmed_booking_exists" ? t.confirmedLimit : result.error,
      !result.ok,
    );
    if (result.ok) {
      bookingRequest.current += 1;
      setBookings((previous) => [{
        booking_id: result.bookingId,
        service_id: selectedService.id,
        service_name: selectedService.name,
        duration_minutes: selectedService.duration_minutes,
        status: "pending",
        starts_at: selectedSlot.starts_at,
        ends_at: selectedSlot.ends_at,
        pending_reschedule_starts_at: null,
        pending_reschedule_ends_at: null,
      }, ...previous]);
      setStep(0);
      setSelectedSlot(null);
      setPhoneNumber("");
      setPhoneTouched(false);
      setPhoneCountry("SI");
      await loadBookings(true);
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
    return result.ok;
  }

  async function submitCancellation(bookingId: string) {
    setSubmitting(true);
    const result = await cancelBooking(bookingId);
    setSubmitting(false);
    showToast(result.ok ? t.cancelSuccess : result.error, !result.ok);
    if (result.ok) await loadBookings();
  }

  const selectionDetails = {
    labels: { service: t.service, duration: t.duration, date: t.date },
    service: selectedService ? serviceTitle(selectedService, language) : "—",
    duration: selectedService ? durationLabel(selectedService.duration_minutes, language) : "—",
    date: selectedSlot ? formatSalonDateTimeRange(selectedSlot.starts_at, selectedSlot.ends_at, language) : t.noTime,
  };
  const review = (
    <>
      <dl className="overflow-hidden rounded-panel border border-line bg-surface text-sm shadow-sm shadow-ink/5">
        <div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5">
          <ReviewIcon kind="date" />
          <div className="min-w-0 flex-1"><dt className="text-xs text-ink-muted">{t.reviewDate}</dt><dd className="mt-1 font-semibold text-ink">{selectedSlot ? formatSalonDate(selectedSlot.starts_at, language) : t.noTime}</dd></div>
          <button type="button" className="min-h-11 shrink-0 text-xs font-semibold text-brand-dark hover:underline" onClick={() => { setAvailabilityLoading(true); setStep(1); }}>{t.change}</button>
        </div>
        <div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5">
          <ReviewIcon kind="time" />
          <div><dt className="text-xs text-ink-muted">{t.reviewTime}</dt><dd className="mt-1 font-semibold text-ink">{selectedSlot ? `${formatSalonTimeRange(selectedSlot.starts_at, selectedSlot.ends_at, language)} (${selectionDetails.duration})` : t.noTime}</dd></div>
        </div>
        <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
          <ReviewIcon kind="service" />
          <div className="min-w-0 flex-1"><dt className="text-xs text-ink-muted">{t.service}</dt><dd className="mt-1 font-semibold text-ink [overflow-wrap:anywhere]">{selectionDetails.service}</dd></div>
          <button type="button" className="min-h-11 shrink-0 text-xs font-semibold text-brand-dark hover:underline" onClick={() => setStep(0)}>{t.change}</button>
        </div>
      </dl>
      <section className={`${panelClass} mt-5`} aria-labelledby="contact-heading">
        <h2 id="contact-heading" className="text-xl font-semibold tracking-tight text-ink">{user ? t.contactTitle : t.signInHeading}</h2>
        {user ? (
          <div className="mt-4">
            <label className="block text-sm font-semibold text-ink" htmlFor="booking-phone">{t.phoneLabel}</label>
            <p id="booking-phone-help" className="mt-1 text-xs leading-relaxed text-ink-muted">{t.phoneHelp}</p>
            <div className="mt-3 flex min-w-0 overflow-hidden rounded-control border border-line-strong bg-surface">
              <select aria-label={t.countryCode} className="w-32 min-w-0 shrink-0 rounded-l-control border-r border-line bg-surface px-2 text-sm text-ink focus-visible:!outline-offset-[-3px]" value={phoneCountry} onChange={(event) => {
                const country = phoneCountries.find((item) => item.code === event.target.value);
                if (country) setPhoneCountry(country.code);
              }}>
                {phoneCountries.map(({ code, name, callingCode }) => <option key={code} value={code} aria-label={`${name} +${callingCode}`}>{code} +{callingCode}</option>)}
              </select>
              <input id="booking-phone" className="min-h-12 min-w-0 flex-1 rounded-r-control bg-surface px-3 text-sm text-ink focus-visible:!outline-offset-[-3px]" type="tel" autoComplete="tel-national" inputMode="tel" maxLength={40} placeholder={phoneCountry === "SI" ? "040 123 456" : t.phoneLabel} value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} onBlur={() => setPhoneTouched(true)} aria-invalid={phoneTouched && !normalizedPhone} aria-describedby={`booking-phone-help${phoneTouched && !normalizedPhone ? " booking-phone-error" : ""}`} required />
            </div>
            {phoneTouched && !normalizedPhone && <p id="booking-phone-error" className="mt-2 text-xs text-[#9b3030]" role="alert">{t.phoneInvalid}</p>}
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t.signInHelp}</p>
            <GoogleSignInButton className="mt-4 min-h-12 w-full" label={t.signInToBook} onClick={() => void signIn()} disabled={submitting} />
          </>
        )}
      </section>
      <p className="mt-4 text-xs leading-relaxed text-ink-muted">{t.approval}</p>
      <p className="mt-2 text-xs leading-relaxed text-ink-muted">{t.cancelRule}</p>
    </>
  );
  const actionDisabled = bookingFormDisabled
    || (step === 1 && (!selectedSlot || availabilityLoading))
    || (step === 2 && (!configured || !selectedSlot || submitting || !user || !normalizedPhone));
  const actionLabel = step === 0 ? t.selectTime : step === 1 ? t.next : submitting ? t.waiting : t.request;

  function advanceBooking() {
    if (actionDisabled) return;
    if (step === 2) {
      void submitBooking();
    } else {
      setStep(step === 0 ? 1 : 2);
    }
  }

  return (
    <main className="min-h-screen pb-[max(5rem,env(safe-area-inset-bottom))]" lang={language}>
      <Toast notice={notice} />
      <AppHeader>
        {user ? (
          <HeaderAuthButton label={t.signOut} action="signOut" onClick={signOut} />
        ) : (
          <HeaderAuthButton label={t.signInShort} accessibleLabel={t.signIn} action="signIn" onClick={() => void signIn()} disabled={submitting} />
        )}
      </AppHeader>

      <div className={`${pageWidth} my-6 sm:my-9`}>
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)] lg:gap-10">
            <section id="book" className="min-w-0 scroll-mt-4" aria-labelledby="booking-heading">
              <ol className="mb-8 flex flex-wrap items-center gap-1 text-xs text-ink-muted sm:mb-10 sm:gap-2 sm:text-sm" aria-label={`${t.step} ${displayStep + 1} / 3`}>
                {[t.service, t.timeStep, t.review].map((label, index) => (
                  <li key={label} className="flex items-center gap-1 sm:gap-2">
                    {index > 0 && <span className={`h-px w-2 sm:w-7 ${index <= displayStep ? "bg-brand-border" : "bg-line"}`} aria-hidden="true" />}
                    <span className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold sm:size-7 ${displayStep === index ? "border-brand bg-brand-soft text-brand-dark" : index < displayStep ? "border-brand bg-brand text-white" : "border-line bg-surface text-ink-muted"}`} aria-current={displayStep === index ? "step" : undefined}>{index < displayStep ? "✓" : index + 1}</span>
                    <span className={displayStep === index ? "font-semibold text-ink" : ""}>{label}</span>
                  </li>
                ))}
              </ol>
              <h1 id="booking-heading" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl" aria-live="polite">{displayStep === 0 ? t.serviceLabel : displayStep === 1 ? t.timeLabel : activeBooking ? t.review : t.reviewHeading}</h1>
              <p className="mt-2 mb-6 text-sm leading-relaxed text-ink-muted sm:mb-8 sm:text-base">{activeBooking ? activeBooking.status === "pending" ? t.pendingReviewHelp : t.confirmedReviewHelp : step === 0 ? t.serviceHelp : step === 1 ? t.timeHelp : t.reviewHelp}</p>

              {activeBooking && user ? (
                <section id="my-bookings" className={`${panelClass} max-w-3xl scroll-mt-4`} aria-labelledby="account-heading">
                  <h2 id="account-heading" className="mb-4 text-xl font-semibold tracking-tight text-ink">{t.summary}</h2>
                  <CustomerBookingRow key={activeBooking.booking_id} booking={activeBooking} language={language} onReschedule={submitReschedule} onCancel={submitCancellation} busy={submitting} />
                </section>
              ) : user && loadingBookings ? (
                <p className={mutedText} role="status">{t.loadingBookings}</p>
              ) : <fieldset disabled={bookingFormDisabled} className="min-w-0">
                {step === 0 && (
                  <div className="flex flex-col gap-3">
                    {services.map((service) => (
                      <button type="button" className="group flex min-h-20 items-center justify-between gap-4 rounded-card border border-line bg-surface px-5 py-4 text-left transition-colors hover:not-disabled:border-brand-border hover:not-disabled:aria-[pressed=false]:bg-surface-muted aria-pressed:border-brand" key={service.id} aria-pressed={selectedServiceId === service.id} onClick={() => {
                        if (selectedServiceId === service.id) return;
                        setSelectedServiceId(service.id);
                        setSelectedSlot(null);
                      }}>
                        <span className="min-w-0"><strong className="block text-base font-semibold text-ink">{serviceTitle(service, language)}</strong><span className="mt-1 block text-sm text-ink-muted">{durationLabel(service.duration_minutes, language)}</span></span>
                        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-line-strong text-lg text-ink-muted group-aria-pressed:border-brand group-aria-pressed:bg-brand group-aria-pressed:text-white">{selectedServiceId === service.id ? "✓" : "+"}</span>
                      </button>
                    ))}
                  </div>
                )}
                {step <= 1 && (
                  configured && selectedService ? (
                    <div hidden={step !== 1}>
                      <AvailabilityPicker key={selectedService.id} dateInputId="booking-availability-date" serviceId={selectedService.id} language={language} selectedSlot={selectedSlot} onSelect={setSelectedSlot} onLoadingChange={setAvailabilityLoading} active={step === 1 && !bookingFormDisabled} />
                    </div>
                  ) : step === 1 ? <div className="rounded-card border border-dashed border-line-strong p-4 text-[13px] text-ink-muted">{t.setup}</div> : null
                )}
                {step === 2 && review}
                <div className={`mt-6 flex justify-between gap-3 ${step === 0 ? "lg:hidden" : ""}`}>
                  {step > 0 && <button className={secondaryButton} type="button" onClick={() => { if (step === 2) setAvailabilityLoading(true); setStep(step === 2 ? 1 : 0); }}>{t.back}</button>}
                  {(step < 2 || user) && <button className={`${primaryButton} ml-auto min-h-12 flex-1 sm:max-w-56 lg:hidden`} type="button" disabled={actionDisabled} onClick={advanceBooking}>{actionLabel}{step < 2 && <span aria-hidden="true">→</span>}</button>}
                </div>
              </fieldset>}
            </section>
            {!bookingFormDisabled && <div className="hidden min-w-0 lg:block">
              <section className={`${panelClass} min-w-0`} aria-labelledby="selection-heading">
                <p className="mb-4 border-b border-line pb-4 text-sm font-semibold text-brand-dark">Kod Klemze</p>
                <h2 id="selection-heading" className="text-xl font-semibold tracking-tight text-ink">{t.selection}</h2>
                <BookingSelectionDetails {...selectionDetails} compact />
                <div className="border-t border-line pt-4">
                  <button className={`${primaryButton} min-h-12 w-full`} type="button" disabled={actionDisabled} onClick={advanceBooking}>{step < 2 ? t.continue : actionLabel}</button>
                  {step === 1 && !selectedSlot && <p className="mt-2 text-center text-xs text-ink-muted">{t.chooseTimeHint}</p>}
                  {step === 2 && !user && <p className="mt-2 text-center text-xs text-ink-muted">{t.signInHint}</p>}
                </div>
              </section>
            </div>}
            {user && activeBooking && <section className={`${panelClass} hidden min-w-0 lg:block`} aria-labelledby="booking-status-heading">
              <p className="mb-4 border-b border-line pb-4 text-sm font-semibold text-brand-dark">Kod Klemze</p>
              <h2 id="booking-status-heading" className="text-xl font-semibold tracking-tight text-ink">{t.bookingStatus}</h2>
              <p className="mt-4 text-sm font-semibold text-ink">
                {activeBooking.status === "pending" || activeBooking.pending_reschedule_starts_at ? t.pending : t.confirmed}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                {activeBooking.status === "pending" ? t.pendingStatusDetail : activeBooking.pending_reschedule_starts_at ? t.rescheduleStatusDetail : t.confirmedStatusDetail}
              </p>
              {activeBooking.pending_reschedule_starts_at && (
                <p className="mt-4 border-t border-line pt-4 text-sm text-ink">
                  <span className="block text-xs text-ink-muted">{t.pendingReschedule}</span>
                  <strong className="mt-1 block">{formatSalonDateTime(activeBooking.pending_reschedule_starts_at, language)}</strong>
                </p>
              )}
            </section>}
          </div>
      </div>
      <AppFooter language={language} onChange={setLanguage} />
      {user?.id === adminUserId && <RoleSwitch href="/admin" label={t.adminHint} />}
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
  onReschedule: (bookingId: string, slot: Slot) => Promise<boolean>;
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
          <button type="button" className={primaryButton} disabled={busy || availabilityLoading || !selectedSlot} onClick={async () => {
            if (selectedSlot && await onReschedule(booking.booking_id, selectedSlot)) setRescheduling(false);
          }}>{t.sendReschedule}</button>
        </div>
      </div>
    );
  }

  return (
    <article className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium text-ink-muted">{t.service}</p>
          <h3 className="mt-1 text-base font-semibold text-ink">{serviceTitle({ id: booking.service_id, name: booking.service_name, duration_minutes: booking.duration_minutes }, language)}</h3>
        </div>
        <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold ${statusStyle}`}>{statusText}</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px]">
        <div className="min-w-0"><dt className="text-[11px] text-ink-muted">{t.date}</dt><dd className="mt-1 font-semibold text-ink">{formatSalonDateTime(booking.starts_at, language)}</dd></div>
        <div className="min-w-0"><dt className="text-[11px] text-ink-muted">{t.duration}</dt><dd className="mt-1 font-semibold text-ink">{durationLabel(booking.duration_minutes, language)}</dd></div>
      </dl>
      {booking.pending_reschedule_starts_at && <p className="mt-3 text-[13px] text-ink-muted">{t.pendingReschedule}: {formatSalonDateTime(booking.pending_reschedule_starts_at, language)}</p>}
      {(booking.status === "pending" || booking.status === "confirmed") && (
        <>
          <p className="mt-3 text-xs leading-relaxed text-ink-muted">{t.cancelRule}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {booking.status === "confirmed" && !booking.pending_reschedule_starts_at && (
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setRescheduling(true); setAvailabilityLoading(true); setSelectedSlot(null); }}>
                {t.reschedule}
              </button>
            )}
            <button type="button" className={dangerButton} disabled={busy} onClick={() => void onCancel(booking.booking_id)}>
              {t.cancel}
            </button>
          </div>
        </>
      )}
    </article>
  );
}
