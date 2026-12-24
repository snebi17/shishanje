"use client";

import Link from "next/link";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import {
  acceptBooking,
  acceptReschedule,
  cancelBookingAsAdmin,
  createAvailability,
  deleteAvailability,
  editBooking,
  rejectReschedule,
} from "@/app/actions/admin";
import type { ActionResult } from "@/app/actions/booking";
import { weekStart } from "@/lib/admin-calendar";
import type { AdminBooking, AdminOverview, AdminService } from "@/lib/admin-types";
import { addCalendarDays, calendarDateInTimeZone } from "@/lib/availability-search";
import { formatSalonDateTime, localDateTimeInSalon, SALON_TIME_ZONE } from "@/lib/format";
import AdminWeekCalendar from "@/components/admin-week-calendar";
import Pagination from "@/components/pagination";

import dialogStyles from "./booking-dialog.module.css";

type Language = "sl" | "en";

const words = {
  sl: {
    title: "Upravljanje terminov",
    loading: "Nalaganje …",
    denied: "Za dostop se prijavite z Googlovim računom brivca.",
    config: "Admin dostop še ni nastavljen. Preverite konfiguracijo Supabase in ADMIN_GOOGLE_EMAILS.",
    saved: "Sprememba je shranjena.",
    requests: "Zahteve",
    bookings: "Termini",
    availability: "Razpoložljivost",
    empty: "Ni zapisov.",
    accept: "Potrdi",
    cancel: "Odpovej",
    edit: "Shrani spremembe",
    reject: "Zavrni",
    reschedule: "Predlagan nov termin",
    service: "Storitev",
    date: "Datum in ura",
    statusPending: "Čaka na potrditev",
    statusConfirmed: "Potrjeno",
    statusCancelled: "Odpovedano",
    addAvailability: "Dodaj razpoložljivost",
    start: "Začetek (Europe/Ljubljana)",
    end: "Konec (Europe/Ljubljana)",
    remove: "Odstrani",
    previous: "Nazaj",
    next: "Naprej",
    editAction: "Uredi",
    history: "Odpovedani",
    calendar: "Koledar",
    pendingCount: "zahtev čaka na potrditev",
    appointment: "Podrobnosti termina",
    phone: "Telefon",
    close: "Zapri",
  },
  en: {
    title: "Booking management",
    loading: "Loading …",
    denied: "Sign in with the barber's Google account to access this page.",
    config: "Admin access is not configured. Check Supabase and ADMIN_GOOGLE_EMAILS.",
    saved: "Changes saved.",
    requests: "Requests",
    bookings: "Bookings",
    availability: "Availability",
    empty: "Nothing to show.",
    accept: "Accept",
    cancel: "Cancel",
    edit: "Save changes",
    reject: "Reject",
    reschedule: "Reschedule request",
    service: "Service",
    date: "Date and time",
    statusPending: "Awaiting approval",
    statusConfirmed: "Confirmed",
    statusCancelled: "Cancelled",
    addAvailability: "Add availability",
    start: "Start (Europe/Ljubljana)",
    end: "End (Europe/Ljubljana)",
    remove: "Remove",
    previous: "Back",
    next: "Next",
    editAction: "Edit",
    history: "Cancelled",
    calendar: "Calendar",
    pendingCount: "requests awaiting approval",
    appointment: "Appointment details",
    phone: "Phone",
    close: "Close",
  },
} as const;

export default function AdminDashboard() {
  const [language, setLanguage] = useState<Language>("sl");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"requests" | "bookings" | "availability">("requests");
  const [page, setPage] = useState(0);
  const [addingAvailability, setAddingAvailability] = useState(false);
  const [week, setWeek] = useState("");
  const [loadedWeek, setLoadedWeek] = useState("");
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const overviewRequest = useRef(0);
  const t = words[language];

  useEffect(() => {
    const today = calendarDateInTimeZone(new Date(), SALON_TIME_ZONE);
    startTransition(() => {
      setWeek(weekStart(today));
      setSelectedDay(today);
    });
  }, []);

  const loadOverview = useCallback(async () => {
    if (!week) return;
    const requestId = ++overviewRequest.current;
    setError("");
    try {
      const response = await fetch(`/api/admin/overview?week=${encodeURIComponent(week)}`, { cache: "no-store" });
      const result = (await response.json()) as AdminOverview | { error: string };
      if (requestId !== overviewRequest.current) return;
      if (!response.ok) {
        setOverview(null);
        setError(
          response.status === 503
            ? t.config
            : response.status === 401 || response.status === 403
              ? t.denied
              : "error" in result
                ? result.error
                : t.denied,
        );
        return;
      }
      if ("error" in result) {
        setOverview(null);
        setError(result.error);
        return;
      }
      setOverview(result);
      setLoadedWeek(week);
    } catch (requestError) {
      if (requestId !== overviewRequest.current) return;
      setOverview(null);
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not load admin data.",
      );
    }
  }, [t.config, t.denied, week]);

  useEffect(() => {
    if (!week) return;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      if (document.visibilityState === "visible") await loadOverview();
      if (!stopped) timer = window.setTimeout(() => void poll(), 30_000);
    };
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void loadOverview();
    };
    timer = window.setTimeout(() => void poll(), 0);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      overviewRequest.current += 1;
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [loadOverview, week]);

  async function mutate(action: Promise<ActionResult>): Promise<boolean> {
    setBusy(true);
    setMessage("");
    try {
      const result = await action;
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      setError("");
      setMessage(t.saved);
      await loadOverview();
      return true;
    } catch (actionError) {
      setBusy(false);
      setError(
        actionError instanceof Error ? actionError.message : "Could not update booking.",
      );
      return false;
    }
  }

  async function saveBooking(
    event: FormEvent<HTMLFormElement>,
    booking: AdminBooking,
  ): Promise<boolean> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    return mutate(
      editBooking({
        bookingId: booking.id,
        serviceId: String(form.get("serviceId") ?? ""),
        startsAt: String(form.get("startsAt") ?? ""),
      }),
    );
  }

  async function addAvailability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const saved = await mutate(createAvailability({
      startsAt: String(form.get("startsAt") ?? ""),
      endsAt: String(form.get("endsAt") ?? ""),
    }));
    if (saved) {
      formElement.reset();
      setAddingAvailability(false);
    }
  }

  const pendingBookings = overview?.bookings.filter((booking) => booking.status === "pending" || booking.pending_reschedule) ?? [];
  const pendingCount = overview?.bookings.reduce(
    (count, booking) => count + Number(booking.status === "pending") + Number(Boolean(booking.pending_reschedule)),
    0,
  ) ?? 0;
  const cancelledBookings = overview?.bookings.filter((booking) => booking.status === "cancelled") ?? [];
  const currentBookings = tab === "requests" ? pendingBookings : cancelledBookings;
  const itemCount = tab === "availability" ? overview?.availability.length ?? 0 : currentBookings.length;
  const currentPage = Math.min(page, Math.max(0, itemCount - 1));
  const selectedBooking = overview?.bookings.find((booking) => booking.id === selectedBookingId);

  function bookingCard(booking: AdminBooking, closeOnSuccess = false) {
    const run = async (action: Promise<ActionResult>) => {
      if (await mutate(action) && closeOnSuccess) setSelectedBookingId(null);
    };
    return (
      <AdminBookingCard
        key={booking.id}
        booking={booking}
        services={overview?.services ?? []}
        language={language}
        busy={busy}
        onAccept={() => void run(acceptBooking(booking.id))}
        onCancel={() => void run(cancelBookingAsAdmin(booking.id))}
        onSave={async (event) => {
          const saved = await saveBooking(event, booking);
          if (saved && closeOnSuccess) setSelectedBookingId(null);
          return saved;
        }}
        onAcceptReschedule={(id) => void run(acceptReschedule(id))}
        onRejectReschedule={(id) => void run(rejectReschedule(id))}
      />
    );
  }

  return (
    <main className="page-shell" lang={language}>
      <header className="site-header">
        <Link className="brand" href="/">
          <span className="brand-mark">S</span>
          <span>Salon</span>
        </Link>
        <div className="header-actions">
          <div className="language-switch" aria-label="Language">
            <button
              type="button"
              aria-pressed={language === "sl"}
              onClick={() => {
                setLanguage("sl");
              }}
            >
              SL
            </button>
            <button
              type="button"
              aria-pressed={language === "en"}
              onClick={() => {
                setLanguage("en");
              }}
            >
              EN
            </button>
          </div>
          <Link className="button button-light button-small" href="/">
            {t.previous}
          </Link>
        </div>
      </header>

      <div className="admin-shell">
        {error && <div className="notice error" role="alert">{error}</div>}
        {message && <div className="notice" role="status">{message}</div>}
        {!overview && !error && <p className="loading">{t.loading}</p>}

        {overview && (
          <>
            <nav className="view-tabs" aria-label={t.title}>
              {(["requests", "bookings", "availability"] as const).map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={tab === item}
                  onClick={() => {
                    setTab(item);
                    setPage(0);
                    setAddingAvailability(false);
                  }}
                >
                  {item === "requests" ? (
                    <>{t.requests}{pendingCount > 0 && <span className="request-count" aria-label={`${pendingCount} ${t.pendingCount}`}>{pendingCount}</span>}</>
                  ) : item === "bookings" ? t.bookings : t.availability}
                </button>
              ))}
            </nav>
            <section className="panel admin-panel">
              {tab === "requests" ? (
                currentBookings.length ? (
                  bookingCard(currentBookings[currentPage])
                ) : <p className="loading">{t.empty}</p>
              ) : tab === "bookings" ? (
                <>
                  <div className="calendar-view-controls">
                    <button type="button" className="text-button" onClick={() => { setShowHistory(!showHistory); setPage(0); }}>
                      {showHistory ? t.calendar : t.history}
                    </button>
                  </div>
                  {showHistory ? (
                    currentBookings.length ? bookingCard(currentBookings[currentPage]) : <p className="loading">{t.empty}</p>
                  ) : loadedWeek !== week ? <p className="loading">{t.loading}</p> : (
                    <>
                      <AdminWeekCalendar
                        bookings={overview.bookings}
                        week={week}
                        selectedDay={selectedDay}
                        selectedBookingId={selectedBookingId}
                        language={language}
                        onWeekChange={(offset) => {
                          setWeek(addCalendarDays(week, offset * 7));
                          setSelectedDay(addCalendarDays(selectedDay, offset * 7));
                          setSelectedBookingId(null);
                        }}
                        onDayChange={(date) => { setSelectedDay(date); setSelectedBookingId(null); }}
                        onBookingSelect={(id) => { setError(""); setSelectedBookingId(id); }}
                      />
                      {selectedBooking && (
                        <BookingDialog title={t.appointment} closeLabel={t.close} onClose={() => setSelectedBookingId(null)}>
                          {error && <div className="notice error" role="alert">{error}</div>}
                          {bookingCard(selectedBooking, true)}
                        </BookingDialog>
                      )}
                    </>
                  )}
                </>
              ) : addingAvailability ? (
                <>
                  <form className="availability-form" onSubmit={addAvailability}>
                    <label>
                      <span>{t.start}</span>
                      <input name="startsAt" type="datetime-local" step={900} required />
                    </label>
                    <label>
                      <span>{t.end}</span>
                      <input name="endsAt" type="datetime-local" step={900} required />
                    </label>
                    <div className="step-actions">
                      <button className="button button-light button-small" type="button" onClick={() => setAddingAvailability(false)}>{t.previous}</button>
                      <button className="button button-primary button-small" disabled={busy}>{t.addAvailability}</button>
                    </div>
                  </form>
                </>
              ) : (
                <>
                  <button className="button button-primary button-small" type="button" onClick={() => setAddingAvailability(true)}>{t.addAvailability}</button>
                  {overview.availability.length ? (
                    <div className="availability-row">
                      <p>
                        {formatSalonDateTime(overview.availability[currentPage].starts_at, language)} —{" "}
                        {formatSalonDateTime(overview.availability[currentPage].ends_at, language)}
                      </p>
                      <button className="button button-danger button-small" type="button" disabled={busy} onClick={() => void mutate(deleteAvailability(overview.availability[currentPage].id))}>{t.remove}</button>
                    </div>
                  ) : <p className="loading">{t.empty}</p>}
                </>
              )}
              {!addingAvailability && (tab !== "bookings" || showHistory) && <Pagination page={currentPage} pages={itemCount} onChange={setPage} previous={t.previous} next={t.next} />}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function BookingDialog({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      className={dialogStyles.dialog}
      ref={dialog}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.close();
        }
      }}
      aria-labelledby="booking-dialog-title"
    >
      <div className={dialogStyles.heading}>
        <h2 id="booking-dialog-title">{title}</h2>
        <button type="button" className="button button-light" aria-label={closeLabel} onClick={() => dialog.current?.close()}>×</button>
      </div>
      {children}
    </dialog>
  );
}

function AdminBookingCard({
  booking,
  services,
  language,
  busy,
  onAccept,
  onCancel,
  onSave,
  onAcceptReschedule,
  onRejectReschedule,
}: {
  booking: AdminBooking;
  services: AdminService[];
  language: Language;
  busy: boolean;
  onAccept: () => void;
  onCancel: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => Promise<boolean>;
  onAcceptReschedule: (id: string) => void;
  onRejectReschedule: (id: string) => void;
}) {
  const t = words[language];
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  if (editOpen) {
    return (
      <form
        className="edit-form"
        onSubmit={async (event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setSaving(true);
          const saved = await onSave(event);
          setSaving(false);
          if (saved) setEditOpen(false);
        }}
      >
        <h2>{t.editAction}</h2>
        <label>
          <span>{t.service}</span>
          <select name="serviceId" defaultValue={booking.service_id}>
            {services.map((service) => (
              <option value={service.id} key={service.id}>{service.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>{t.date}</span>
          <input name="startsAt" type="datetime-local" step={900} defaultValue={localDateTimeInSalon(booking.starts_at)} required />
        </label>
        <div className="step-actions">
          <button className="button button-light button-small" type="button" onClick={() => setEditOpen(false)}>{t.previous}</button>
          <button className="button button-primary button-small" disabled={busy || saving}>{t.edit}</button>
        </div>
      </form>
    );
  }

  return (
    <article className="admin-card">
      <div className="admin-card-main">
        <div>
          <h3>{booking.customer_name}</h3>
          <p>{booking.customer_email}</p>
          {booking.phone_number && <p>{t.phone}: {booking.phone_number}</p>}
          <p>
            {booking.service_name} · {formatSalonDateTime(booking.starts_at, language)}
          </p>
          <span className={`status-pill${booking.status === "confirmed" ? " confirmed" : ""}`}>
            {booking.status === "pending"
              ? t.statusPending
              : booking.status === "confirmed"
                ? t.statusConfirmed
                : t.statusCancelled}
          </span>
        </div>
        {booking.status === "pending" && (
          <button className="button button-primary button-small" disabled={busy} onClick={onAccept}>
            {t.accept}
          </button>
        )}
      </div>

      {booking.pending_reschedule && (
        <div className="reschedule-request">
          <p>
            <strong>{t.reschedule}:</strong>{" "}
            {formatSalonDateTime(booking.pending_reschedule.starts_at, language)}
          </p>
          <div className="admin-actions">
            <button
              className="button button-primary button-small"
              disabled={busy}
              onClick={() => onAcceptReschedule(booking.pending_reschedule!.id)}
            >
              {t.accept}
            </button>
            <button
              className="button button-light button-small"
              disabled={busy}
              onClick={() => onRejectReschedule(booking.pending_reschedule!.id)}
            >
              {t.reject}
            </button>
          </div>
        </div>
      )}

      {booking.status !== "cancelled" && (
        <div className="admin-actions">
          <button
            className="button button-light button-small"
            type="button"
            onClick={() => setEditOpen(!editOpen)}
          >
            {t.editAction}
          </button>
          <button
            className="button button-danger button-small"
            disabled={busy}
            onClick={onCancel}
          >
            {t.cancel}
          </button>
        </div>
      )}

    </article>
  );
}
