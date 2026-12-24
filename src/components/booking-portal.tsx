"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isAuthSessionMissingError, type User } from "@supabase/supabase-js";

import {
  cancelBooking,
  requestBooking,
  requestReschedule,
} from "@/app/actions/booking";
import type { BookingView } from "@/lib/database.types";
import { formatSalonDateTime } from "@/lib/format";
import { normalizePhoneNumber } from "@/lib/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import AvailabilityPicker, { type Slot } from "@/components/availability-picker";
import Pagination from "@/components/pagination";

type Language = "sl" | "en";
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
    phone: "Telefonska številka",
    phoneHint: "Vključite klicno številko države, na primer +386.",
    phoneInvalid: "Vnesite veljavno mednarodno telefonsko številko.",
    request: "Pošlji zahtevo",
    signInToBook: "Nadaljujte z Googlom",
    approval: "Termin je potrjen, ko ga brivec sprejme.",
    cancelRule: "Spremembe in odpovedi so možne do 2 uri pred terminom.",
    waiting: "Prijavljanje …",
    bookingSuccess: "Zahteva je poslana. Brivec jo mora še potrditi.",
    pendingLimit: "Na potrditev lahko čaka samo ena zahteva za rezervacijo.",
    rescheduleSuccess: "Predlog za nov termin je poslan brivcu.",
    cancelSuccess: "Termin je odpovedan.",
    accountTitle: "Vaši termini",
    accountEmpty: "Za ta račun še ni rezervacij.",
    pending: "Čaka na potrditev",
    confirmed: "Potrjeno",
    cancelled: "Odpovedano",
    pendingReschedule: "Zahtevana nova ura",
    reschedule: "Predlagaj drug termin",
    sendReschedule: "Pošlji predlog",
    cancel: "Odpovej",
    adminHint: "Upravljanje salona",
    back: "Nazaj",
    next: "Naprej",
    step: "Korak",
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
    phone: "Phone number",
    phoneHint: "Include the country calling code, for example +386.",
    phoneInvalid: "Enter a valid international phone number.",
    request: "Request booking",
    signInToBook: "Continue with Google",
    approval: "Your appointment is confirmed after the barber accepts it.",
    cancelRule: "Changes and cancellations are available until 2 hours before.",
    waiting: "Signing in …",
    bookingSuccess: "Request sent. The barber still needs to accept it.",
    pendingLimit: "Only one booking request can await approval at a time.",
    rescheduleSuccess: "Your new-time request has been sent to the barber.",
    cancelSuccess: "Your appointment has been cancelled.",
    accountTitle: "Your bookings",
    accountEmpty: "There are no bookings for this account yet.",
    pending: "Awaiting approval",
    confirmed: "Confirmed",
    cancelled: "Cancelled",
    pendingReschedule: "New time requested",
    reschedule: "Request a new time",
    sendReschedule: "Send request",
    cancel: "Cancel",
    adminHint: "Manage salon",
    back: "Back",
    next: "Next",
    step: "Step",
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
  const [services, setServices] = useState(defaultServices);
  const [selectedServiceId, setSelectedServiceId] = useState("fast-fade");
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);
  const [phone, setPhone] = useState("");
  const [bookings, setBookings] = useState<BookingView[]>([]);
  const [view, setView] = useState<"book" | "account">("book");
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [bookingPage, setBookingPage] = useState(0);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const [isError, setIsError] = useState(false);

  const t = copy[language];
  const configured = isSupabaseConfigured();
  const selectedService = useMemo(
    () => services.find((service) => service.id === selectedServiceId) ?? services[0],
    [selectedServiceId, services],
  );
  const currentBookingPage = Math.min(bookingPage, Math.max(0, bookings.length - 1));

  const showNotice = useCallback((message: string, error = false) => {
    setNotice(message);
    setIsError(error);
  }, []);
  const loadBookings = useCallback(async () => {
    if (!configured || !user) {
      setBookings([]);
      return;
    }
    setLoadingBookings(true);
    const { data, error } = await createSupabaseBrowserClient().rpc("get_my_bookings");
    setLoadingBookings(false);
    if (error) {
      showNotice(error.message, true);
      return;
    }
    setBookings(data ?? []);
  }, [configured, showNotice, user]);

  useEffect(() => {
    const authError = new URLSearchParams(window.location.search).get("auth");
    if (authError === "failed") {
      void Promise.resolve().then(() => {
        showNotice("Google sign-in did not complete. Please try again.", true);
      });
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (!configured) return;
    const supabase = createSupabaseBrowserClient();
    void supabase.auth.getUser().then(({ data, error }) => {
      if (error && !isAuthSessionMissingError(error)) showNotice(error.message, true);
      setUser(data.user);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    void supabase
      .from("services")
      .select("id, name, duration_minutes")
      .eq("is_active", true)
      .then(({ data, error }) => {
        if (error) {
          showNotice(error.message, true);
          return;
        }
        if (data?.length) setServices(data);
      });

    return () => subscription.unsubscribe();
  }, [configured, showNotice]);

  async function signIn() {
    if (!configured) {
      showNotice(t.setup, true);
      return;
    }
    setSubmitting(true);
    const { error } = await createSupabaseBrowserClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    setSubmitting(false);
    if (error) showNotice(error.message, true);
  }

  async function signOut() {
    const { error } = await createSupabaseBrowserClient().auth.signOut();
    if (error) {
      showNotice(error.message, true);
      return;
    }
    setUser(null);
    setBookings([]);
    setView("book");
    setBookingPage(0);
    showNotice("");
  }

  async function submitBooking() {
    if (!selectedService || !selectedSlot) return;
    if (!user) {
      await signIn();
      return;
    }
    if (!normalizePhoneNumber(phone)) {
      showNotice(t.phoneInvalid, true);
      return;
    }

    setSubmitting(true);
    const result = await requestBooking({
      serviceId: selectedService.id,
      startsAt: selectedSlot.starts_at,
      phone,
    });
    setSubmitting(false);
    showNotice(
      result.ok ? t.bookingSuccess : result.code === "pending_booking_exists" ? t.pendingLimit : result.error,
      !result.ok,
    );
    if (result.ok) {
      setView("account");
      setStep(0);
      setSelectedSlot(null);
      setPhone("");
      setBookingPage(0);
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
    showNotice(result.ok ? t.rescheduleSuccess : result.error, !result.ok);
    if (result.ok) await loadBookings();
  }

  async function submitCancellation(bookingId: string) {
    setSubmitting(true);
    const result = await cancelBooking(bookingId);
    setSubmitting(false);
    showNotice(result.ok ? t.cancelSuccess : result.error, !result.ok);
    if (result.ok) await loadBookings();
  }

  function changeLanguage(value: Language) {
    setLanguage(value);
  }

  function changeView(nextView: "book" | "account") {
    setView(nextView);
    if (nextView === "account" && user) void loadBookings();
  }

  return (
    <main className="page-shell" lang={language}>
      <header className="site-header">
        <Link className="brand" href="/" aria-label="Salon home">
          <span className="brand-mark">S</span>
          <span>Salon</span>
        </Link>
        <div className="header-actions">
          <div className="language-switch" aria-label="Language">
            <button
              type="button"
              aria-pressed={language === "sl"}
              onClick={() => changeLanguage("sl")}
            >
              SL
            </button>
            <button
              type="button"
              aria-pressed={language === "en"}
              onClick={() => changeLanguage("en")}
            >
              EN
            </button>
          </div>
          {user ? (
            <>
              <button
                type="button"
                className="button button-light button-small"
                onClick={() => changeView(view === "account" ? "book" : "account")}
              >
                {view === "account" ? t.navBook : t.navAccount}
              </button>
              <button type="button" className="text-button" onClick={signOut}>
                {t.signOut}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button button-light button-small"
              onClick={signIn}
              disabled={submitting}
            >
              {t.signIn}
            </button>
          )}
        </div>
      </header>

      <div className="content-shell">
        {notice && <div className={`notice${isError ? " error" : ""}`} role="status">{notice}</div>}

        {view === "book" || !user ? (
          <section className="panel" aria-labelledby="booking-heading">
            <div className="panel-heading">
              <h1 id="booking-heading" aria-live="polite">{step === 0 ? t.serviceLabel : step === 1 ? t.timeLabel : t.summary}</h1>
              <span className="step-count">{t.step} {step + 1} / 3</span>
            </div>

            {step === 0 && (
              <div className="service-grid">
                {services.map((service) => (
                  <button
                    type="button"
                    className="service-card"
                    key={service.id}
                    aria-pressed={selectedServiceId === service.id}
                    onClick={() => {
                      if (selectedServiceId === service.id) return;
                      setSelectedServiceId(service.id);
                      setSelectedSlot(null);
                    }}
                  >
                    <strong>{serviceTitle(service, language)}</strong>
                    <span>{durationLabel(service.duration_minutes, language)}</span>
                  </button>
                ))}
              </div>
            )}

            {step <= 1 && (
              configured && selectedService ? (
                <div hidden={step !== 1}>
                  <AvailabilityPicker
                    key={selectedService.id}
                    serviceId={selectedService.id}
                    language={language}
                    selectedSlot={selectedSlot}
                    onSelect={setSelectedSlot}
                    onLoadingChange={setAvailabilityLoading}
                    active={step === 1}
                  />
                </div>
              ) : step === 1 ? <div className="empty-state">{t.setup}</div> : null
            )}

            {step === 2 && (
              <div className="booking-summary">
                <div className="summary-row"><span>{t.service}</span><strong>{selectedService ? serviceTitle(selectedService, language) : "—"}</strong></div>
                <div className="summary-row"><span>{t.date}</span><strong>{selectedSlot ? formatSalonDateTime(selectedSlot.starts_at, language) : "—"}</strong></div>
                <div className="summary-row"><span>{t.duration}</span><strong>{selectedService ? durationLabel(selectedService.duration_minutes, language) : "—"}</strong></div>
                {user && (
                  <label className="phone-field">
                    <span>{t.phone}</span>
                    <input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} aria-describedby="phone-hint" required />
                    <small id="phone-hint">{t.phoneHint}</small>
                  </label>
                )}
                <p className="summary-footnote">{t.approval}</p>
                <p className="summary-footnote">{t.cancelRule}</p>
              </div>
            )}

            <div className="step-actions">
              {step > 0 && (
                <button className="button button-light" type="button" onClick={() => { if (step === 2) setAvailabilityLoading(true); setStep(step === 2 ? 1 : 0); }}>{t.back}</button>
              )}
              {step < 2 ? (
                <button className="button button-primary" type="button" disabled={step === 1 && (!selectedSlot || availabilityLoading)} onClick={() => setStep(step === 0 ? 1 : 2)}>{t.next}</button>
              ) : (
                <button className="button button-primary" type="button" disabled={!configured || !selectedSlot || submitting} onClick={submitBooking}>
                  {submitting ? t.waiting : user ? t.request : t.signInToBook}
                </button>
              )}
            </div>
          </section>
        ) : (
          <section className="panel account-panel" aria-labelledby="account-heading">
            <h1 id="account-heading">{t.accountTitle}</h1>
            {loadingBookings ? (
              <p className="loading">{t.loading}</p>
            ) : bookings.length ? (
              <>
                <CustomerBookingRow
                  key={bookings[currentBookingPage].booking_id}
                  booking={bookings[currentBookingPage]}
                  language={language}
                  onReschedule={submitReschedule}
                  onCancel={submitCancellation}
                  busy={submitting}
                />
                <Pagination page={currentBookingPage} pages={bookings.length} onChange={setBookingPage} previous={t.back} next={t.next} />
              </>
            ) : (
              <p className="loading">{t.accountEmpty}</p>
            )}
            <Link className="text-button admin-link" href="/admin">{t.adminHint}</Link>
          </section>
        )}
      </div>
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

  const statusText =
    booking.status === "confirmed"
      ? t.confirmed
      : booking.status === "cancelled"
        ? t.cancelled
        : t.pending;

  if (rescheduling && !booking.pending_reschedule_starts_at) {
    return (
      <div className="reschedule-box">
        <AvailabilityPicker
          serviceId={booking.service_id}
          language={language}
          selectedSlot={selectedSlot}
          onSelect={setSelectedSlot}
          onLoadingChange={setAvailabilityLoading}
        />
        <div className="step-actions">
          <button type="button" className="button button-light button-small" onClick={() => setRescheduling(false)}>{t.back}</button>
          <button type="button" className="button button-primary button-small" disabled={busy || availabilityLoading || !selectedSlot} onClick={() => { if (selectedSlot) void onReschedule(booking.booking_id, selectedSlot); }}>{t.sendReschedule}</button>
        </div>
      </div>
    );
  }

  return (
    <article className="booking-row">
      <div>
        <h4>{serviceTitle({ id: booking.service_id, name: booking.service_name, duration_minutes: booking.duration_minutes }, language)}</h4>
        <p>{formatSalonDateTime(booking.starts_at, language)}</p>
        <span className={`status-pill${booking.status === "confirmed" ? " confirmed" : ""}`}>
          {statusText}
        </span>
        {booking.pending_reschedule_starts_at && (
          <p>
            {t.pendingReschedule}: {formatSalonDateTime(booking.pending_reschedule_starts_at, language)}
          </p>
        )}
      </div>
      {booking.status !== "cancelled" && (
        <div className="booking-actions">
          {booking.status === "confirmed" && !booking.pending_reschedule_starts_at && (
              <button
                type="button"
                className="button button-light button-small"
                onClick={() => {
                  setRescheduling(true);
                  setAvailabilityLoading(true);
                  setSelectedSlot(null);
                }}
              >
                {t.reschedule}
              </button>
            )}
          <button
            type="button"
            className="button button-danger button-small"
            disabled={busy}
            onClick={() => void onCancel(booking.booking_id)}
          >
            {t.cancel}
          </button>
        </div>
      )}
    </article>
  );
}
