"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import {
  acceptBooking,
  acceptReschedule,
  cancelBookingAsAdmin,
  createAdminBooking,
  editBooking,
  rejectReschedule,
  searchAdminCustomers,
} from "@/app/actions/admin";
import type { ActionResult } from "@/app/actions/booking";
import { weekStart } from "@/lib/admin-calendar";
import type { AdminBooking, AdminCustomer, AdminOverview, AdminService } from "@/lib/admin-types";
import { addCalendarDays, calendarDateInTimeZone, isCustomerBookingDay } from "@/lib/availability-search";
import { formatSalonDateTime, localDateTimeInSalon, SALON_TIME_ZONE } from "@/lib/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import AdminWeekCalendar from "@/components/admin-week-calendar";
import Pagination from "@/components/pagination";
import { Toast, useToast } from "@/components/toast";
import { AppFooter, AppHeader, confirmedBadgeColors, dangerButton, formClass, HeaderAuthButton, mutedText, noticeClass, pageWidth, panelClass, primaryButton, quietButton, RoleSwitch, secondaryButton, type Language } from "@/components/ui";

const words = {
  sl: {
    title: "Upravljanje terminov",
    signOut: "Odjava",
    signOutFailed: "Odjava ni uspela. Poskusite znova.",
    subtitle: "Preglejte koledar in odgovorite na zahteve strank.",
    loading: "Nalaganje …",
    denied: "Za dostop se prijavite z Googlovim računom brivca.",
    config: "Admin dostop še ni nastavljen. Preverite konfiguracijo Supabase in ADMIN_GOOGLE_EMAILS.",
    saved: "Sprememba je shranjena.",
    requests: "Zahteve",
    empty: "Ni zapisov.",
    accept: "Potrdi",
    cancel: "Odpovej",
    edit: "Shrani spremembe",
    reject: "Zavrni",
    reschedule: "Predlagan nov termin",
    service: "Storitev",
    phone: "Telefon",
    date: "Datum in ura",
    statusPending: "Čaka na potrditev",
    statusConfirmed: "Potrjeno",
    statusCancelled: "Odpovedano",
    start: "Začetek (Europe/Ljubljana)",
    previous: "Nazaj",
    next: "Naprej",
    editAction: "Uredi",
    history: "Odpovedani",
    calendar: "Koledar",
    pendingCount: "zahtev čaka na potrditev",
    appointment: "Podrobnosti termina",
    close: "Zapri",
    customerView: "Pogled stranke",
    customerType: "Vrsta stranke",
    newBooking: "Nov termin",
    registeredCustomer: "Registrirana stranka",
    walkIn: "Stranka brez računa",
    customerSearch: "Ime ali e-pošta stranke",
    search: "Poišči",
    searchMore: "Preveč rezultatov. Vnesite natančnejše ime ali e-pošto.",
    noCustomers: "Ni najdenih strank.",
    selectCustomer: "Izberite registrirano stranko.",
    walkInName: "Ime stranke",
    pastHint: "Pretekli termini so lahko samodejno izbrisani takoj po shranitvi.",
    createBooking: "Potrdi termin",
    noRequests: "Ni novih zahtev.",
    oldestFirst: "Najstarejša zahteva je na vrhu.",
    newRequest: "Nova rezervacija",
    rescheduleRequest: "Sprememba termina",
    requestedTime: "Želeni termin",
    currentTime: "Trenutni termin",
    proposedTime: "Predlagani termin",
    currentStaysConfirmed: "Trenutni termin ostane potrjen do odločitve.",
    cancelAppointment: "Odpovej termin",
  },
  en: {
    title: "Booking management",
    signOut: "Sign out",
    signOutFailed: "Could not sign out. Please try again.",
    subtitle: "Review your calendar and respond to customer requests.",
    loading: "Loading …",
    denied: "Sign in with the barber's Google account to access this page.",
    config: "Admin access is not configured. Check Supabase and ADMIN_GOOGLE_EMAILS.",
    saved: "Changes saved.",
    requests: "Requests",
    empty: "Nothing to show.",
    accept: "Accept",
    cancel: "Cancel",
    edit: "Save changes",
    reject: "Reject",
    reschedule: "Reschedule request",
    service: "Service",
    phone: "Phone",
    date: "Date and time",
    statusPending: "Awaiting approval",
    statusConfirmed: "Confirmed",
    statusCancelled: "Cancelled",
    start: "Start (Europe/Ljubljana)",
    previous: "Back",
    next: "Next",
    editAction: "Edit",
    history: "Cancelled",
    calendar: "Calendar",
    pendingCount: "requests awaiting approval",
    appointment: "Appointment details",
    close: "Close",
    customerView: "Customer view",
    customerType: "Customer type",
    newBooking: "New booking",
    registeredCustomer: "Registered customer",
    walkIn: "Walk-in",
    customerSearch: "Customer name or email",
    search: "Search",
    searchMore: "Too many results. Enter a more specific name or email.",
    noCustomers: "No customers found.",
    selectCustomer: "Select a registered customer.",
    walkInName: "Customer name",
    pastHint: "Past appointments may be automatically deleted shortly after saving.",
    createBooking: "Confirm booking",
    noRequests: "No new requests.",
    oldestFirst: "Oldest request first.",
    newRequest: "New booking request",
    rescheduleRequest: "Reschedule request",
    requestedTime: "Requested time",
    currentTime: "Current appointment",
    proposedTime: "Proposed time",
    currentStaysConfirmed: "The current appointment stays confirmed until a decision is made.",
    cancelAppointment: "Cancel appointment",
  },
} as const;

export default function AdminDashboard() {
  const router = useRouter();
  const [language, setLanguage] = useState<Language>("sl");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  const { notice, showToast, clearToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [page, setPage] = useState(0);
  const [week, setWeek] = useState("");
  const [loadedWeek, setLoadedWeek] = useState("");
  const [selectedDay, setSelectedDay] = useState("");
  const [showClosedDays, setShowClosedDays] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [creatingBooking, setCreatingBooking] = useState(false);
  const [flyingRequestId, setFlyingRequestId] = useState<string | null>(null);
  const overviewRequest = useRef(0);
  const t = words[language];

  async function signOut() {
    setSigningOut(true);
    clearToast();
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) {
        showToast(error.message, true);
        return;
      }
      router.replace("/");
    } catch (signOutError) {
      showToast(signOutError instanceof Error ? signOutError.message : t.signOutFailed, true);
    } finally {
      setSigningOut(false);
    }
  }

  useEffect(() => {
    const today = calendarDateInTimeZone(new Date(), SALON_TIME_ZONE);
    startTransition(() => {
      setWeek(weekStart(today));
      setSelectedDay(isCustomerBookingDay(today) ? today : addCalendarDays(weekStart(today), 1));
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

  async function mutate(action: Promise<ActionResult>, afterSuccess?: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    clearToast();
    try {
      const result = await action;
      if (!result.ok) {
        showToast(result.error, true);
        return false;
      }
      setError("");
      showToast(t.saved);
      if (afterSuccess) await afterSuccess();
      await loadOverview();
      return true;
    } catch (actionError) {
      showToast(
        actionError instanceof Error ? actionError.message : "Could not update booking.",
        true,
      );
      return false;
    } finally {
      setFlyingRequestId(null);
      setBusy(false);
    }
  }

  async function saveBooking(
    event: FormEvent<HTMLFormElement>,
    booking: AdminBooking,
  ): Promise<boolean> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const startsAt = String(form.get("startsAt") ?? "");
    const saved = await mutate(
      editBooking({
        bookingId: booking.id,
        serviceId: String(form.get("serviceId") ?? ""),
        startsAt,
      }),
    );
    if (saved && !isCustomerBookingDay(startsAt.slice(0, 10))) setShowClosedDays(true);
    return saved;
  }

  const pendingBookings = overview?.bookings.filter((booking) => booking.status === "pending" || booking.pending_reschedule) ?? [];
  const pendingCount = overview?.bookings.reduce(
    (count, booking) => count + Number(booking.status === "pending") + Number(Boolean(booking.pending_reschedule)),
    0,
  ) ?? 0;
  const cancelledBookings = overview?.bookings.filter((booking) => booking.status === "cancelled") ?? [];
  const currentPage = Math.min(page, Math.max(0, cancelledBookings.length - 1));
  const selectedBooking = overview?.bookings.find((booking) => booking.id === selectedBookingId);

  function bookingCard(booking: AdminBooking, closeOnSuccess = false, inQueue = false) {
    const run = async (action: Promise<ActionResult>, accepted = false) => {
      const animate = inQueue && accepted ? async () => {
        setFlyingRequestId(booking.id);
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 320));
        }
      } : undefined;
      if (await mutate(action, animate) && closeOnSuccess) setSelectedBookingId(null);
    };
    return (
      <AdminBookingCard
        key={booking.id}
        booking={booking}
        services={overview?.services ?? []}
        language={language}
        busy={busy}
        inQueue={inQueue}
        onAccept={() => void run(acceptBooking(booking.id), true)}
        onCancel={() => void run(cancelBookingAsAdmin(booking.id))}
        onSave={async (event) => {
          const saved = await saveBooking(event, booking);
          if (saved && closeOnSuccess) setSelectedBookingId(null);
          return saved;
        }}
        onAcceptReschedule={(id) => void run(acceptReschedule(id), true)}
        onRejectReschedule={(id) => void run(rejectReschedule(id))}
      />
    );
  }

  return (
    <main className="min-h-screen pb-[max(5rem,env(safe-area-inset-bottom))]" lang={language}>
      {!creatingBooking && !selectedBooking && <Toast notice={notice} />}
      <AppHeader>
        <HeaderAuthButton label={t.signOut} action="signOut" onClick={() => void signOut()} disabled={signingOut} />
      </AppHeader>
      <div className={`${pageWidth} my-6 sm:my-9`}>
          {error && <div className={noticeClass(true)} role="alert">{error}</div>}
          {!overview && !error && <p className={mutedText}>{t.loading}</p>}
          {overview && (
            <>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{t.title}</h1>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted sm:text-base">{t.subtitle}</p>
                </div>
                <button className={primaryButton} type="button" onClick={() => { setError(""); setSelectedBookingId(null); setCreatingBooking(true); }}><span aria-hidden="true">＋</span> {t.newBooking}</button>
              </div>
              {creatingBooking && (
                <BookingDialog title={t.newBooking} closeLabel={t.close} onClose={() => setCreatingBooking(false)}>
                  <Toast notice={notice} />
                  <ManualBookingForm services={overview.services} language={language} busy={busy} onCreate={async (input) => {
                    if (await mutate(createAdminBooking(input))) {
                      const date = input.startsAt.slice(0, 10);
                      setWeek(weekStart(date));
                      setSelectedDay(date);
                      if (!isCustomerBookingDay(date)) setShowClosedDays(true);
                      setCreatingBooking(false);
                    }
                  }} />
                </BookingDialog>
              )}
              <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
                <div className="grid min-w-0 gap-4">
                  <section id="admin-calendar" className={`${panelClass} min-w-0 scroll-mt-4`} aria-labelledby="calendar-heading">
                    {loadedWeek !== week ? <p className={mutedText}>{t.loading}</p> : (
                      <AdminWeekCalendar bookings={overview.bookings} week={week} selectedDay={selectedDay} selectedBookingId={selectedBookingId} showClosedDays={showClosedDays} language={language} onShowClosedDaysChange={(show) => {
                        setShowClosedDays(show);
                        if (!show && !isCustomerBookingDay(selectedDay)) {
                          setSelectedDay(addCalendarDays(week, 1));
                          setSelectedBookingId(null);
                        }
                      }} onWeekChange={(offset) => {
                        setWeek(addCalendarDays(week, offset * 7));
                        setSelectedDay(addCalendarDays(selectedDay, offset * 7));
                        setSelectedBookingId(null);
                      }} onDayChange={(date) => { setSelectedDay(date); setSelectedBookingId(null); }} onBookingSelect={(id) => { setError(""); setSelectedBookingId(id); }} />
                    )}
                  </section>
                </div>
                <div className="grid min-w-0 content-start gap-5">
                  <section id="admin-requests" className={`${panelClass} min-w-0 scroll-mt-4`} aria-labelledby="requests-heading">
                    <div className="flex items-center justify-between gap-3">
                      <h2 id="requests-heading" className="text-xl font-semibold tracking-tight text-ink">{t.requests}</h2>
                      <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-dark" aria-label={`${pendingCount} ${t.pendingCount}`}>{pendingCount}</span>
                    </div>
                    {pendingBookings.length ? (
                      <>
                        <p className="mt-2 text-xs text-ink-muted">{t.oldestFirst}</p>
                        <div className="relative mx-1 mb-2 mt-3 pt-3" aria-live="polite">
                          {pendingBookings.length > 2 && <div aria-hidden="true" className="absolute inset-x-4 top-0 h-full rotate-[-2deg] rounded-card border border-line bg-brand-soft" />}
                          {pendingBookings.length > 1 && <div aria-hidden="true" className="absolute inset-x-2 top-1 h-full rotate-[1deg] rounded-card border border-line bg-surface-muted" />}
                          <div className={`relative rounded-card border border-line bg-surface p-4 shadow-sm shadow-ink/5 transition-[translate,rotate,opacity] duration-300 ease-in motion-reduce:transition-none ${flyingRequestId === pendingBookings[0].id ? "pointer-events-none translate-x-16 -translate-y-8 rotate-6 opacity-0" : ""}`}>
                            {bookingCard(pendingBookings[0], false, true)}
                          </div>
                        </div>
                      </>
                    ) : <p className="mt-4 rounded-card bg-surface-muted p-4 text-sm text-ink-muted">{t.noRequests}</p>}
                  </section>
                  <details className={panelClass}>
                    <summary className="cursor-pointer text-sm font-semibold text-brand-dark">{t.history}</summary>
                    <div className="mt-4">
                      {cancelledBookings.length ? bookingCard(cancelledBookings[currentPage]) : <p className={mutedText}>{t.empty}</p>}
                      <Pagination page={currentPage} pages={cancelledBookings.length} onChange={setPage} previous={t.previous} next={t.next} />
                    </div>
                  </details>
                </div>
              </div>
              {selectedBooking && <BookingDialog title={t.appointment} closeLabel={t.close} onClose={() => setSelectedBookingId(null)}><Toast notice={notice} />{bookingCard(selectedBooking, true)}</BookingDialog>}
            </>
          )}
      </div>
      <AppFooter language={language} onChange={setLanguage} />
      <RoleSwitch href="/" label={t.customerView} />
    </main>
  );
}

function ManualBookingForm({
  services,
  language,
  busy,
  onCreate,
}: {
  services: AdminService[];
  language: Language;
  busy: boolean;
  onCreate: (input: {
    customerId: string | null;
    walkInName: string | null;
    serviceId: string;
    startsAt: string;
  }) => Promise<void>;
}) {
  const t = words[language];
  const [kind, setKind] = useState<"registered" | "walk-in">("registered");
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<AdminCustomer[] | null>(null);
  const [selected, setSelected] = useState<AdminCustomer | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const searchVersion = useRef(0);

  async function search() {
    const version = ++searchVersion.current;
    setSearching(true);
    setSearchError("");
    setCustomers(null);
    setSelected(null);
    try {
      const result = await searchAdminCustomers(query);
      if (version !== searchVersion.current) return;
      if (!result.ok) setSearchError(result.error);
      else {
        setCustomers(result.customers);
        setHasMore(result.hasMore);
      }
    } catch (error) {
      if (version === searchVersion.current) {
        setSearchError(error instanceof Error ? error.message : "Could not search customers.");
      }
    } finally {
      if (version === searchVersion.current) setSearching(false);
    }
  }

  return (
    <form className={formClass} onSubmit={(event) => {
      event.preventDefault();
      if (kind === "registered" && !selected) {
        setSearchError(t.selectCustomer);
        return;
      }
      const form = new FormData(event.currentTarget);
      void onCreate({
        customerId: kind === "registered" ? selected?.id ?? null : null,
        walkInName: kind === "walk-in" ? String(form.get("walkInName") ?? "") : null,
        serviceId: String(form.get("serviceId") ?? ""),
        startsAt: String(form.get("startsAt") ?? ""),
      });
    }}>
      <label>
        <span>{t.customerType}</span>
        <select value={kind} onChange={(event) => setKind(event.target.value === "walk-in" ? "walk-in" : "registered")}>
          <option value="registered">{t.registeredCustomer}</option>
          <option value="walk-in">{t.walkIn}</option>
        </select>
      </label>
      {kind === "registered" ? (
        <>
          <label>
            <span>{t.customerSearch}</span>
            <input value={query} maxLength={100} onChange={(event) => {
              searchVersion.current += 1;
              setSearching(false);
              setQuery(event.target.value);
              setCustomers(null);
              setSelected(null);
              setSearchError("");
            }} />
          </label>
          <button type="button" className={secondaryButton} disabled={searching || busy} onClick={() => void search()}>{t.search}</button>
          {searchError && <p className={noticeClass(true)} role="alert">{searchError}</p>}
          {selected && <p role="status">{selected.display_name ? `${selected.display_name} · ` : ""}{selected.email}</p>}
          {!selected && customers?.map((customer) => (
            <button type="button" className={secondaryButton} key={customer.id} onClick={() => { setSelected(customer); setSearchError(""); }}>
              {customer.display_name || customer.email}{customer.display_name ? ` · ${customer.email}` : ""}
            </button>
          ))}
          {!selected && customers?.length === 0 && <p>{t.noCustomers}</p>}
          {!selected && hasMore && customers && <p>{t.searchMore}</p>}
        </>
      ) : (
        <label>
          <span>{t.walkInName}</span>
          <input name="walkInName" maxLength={100} required />
        </label>
      )}
      <label>
        <span>{t.service}</span>
        <select name="serviceId" required>
          {services.map((service) => <option value={service.id} key={service.id}>{service.name}</option>)}
        </select>
      </label>
      <label>
        <span>{t.start}</span>
        <input name="startsAt" type="datetime-local" step={900} required />
      </label>
      <p className={mutedText}>{t.pastHint}</p>
      <button className={primaryButton} disabled={busy || searching || services.length === 0}>{t.createBooking}</button>
    </form>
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
      className="m-auto max-h-[calc(100dvh_-_32px)] w-[min(480px,calc(100%_-_32px))] overflow-y-auto rounded-panel border border-line bg-surface p-5 text-ink shadow-xl shadow-ink/10 backdrop:bg-black/40 sm:p-6"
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
      <div className="mb-5 flex items-center justify-between gap-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-ink">
        <h2 id="booking-dialog-title">{title}</h2>
        <button type="button" className={`${secondaryButton} !w-11 !px-0 !text-[22px]`} aria-label={closeLabel} onClick={() => dialog.current?.close()}>×</button>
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
  inQueue,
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
  inQueue: boolean;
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
        className={formClass}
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
        <div className="mt-5 flex justify-between gap-2.5 [&>button:last-child]:ml-auto">
          <button className={secondaryButton} type="button" onClick={() => setEditOpen(false)}>{t.previous}</button>
          <button className={primaryButton} disabled={busy || saving}>{t.edit}</button>
        </div>
      </form>
    );
  }

  const proposal = booking.status === "confirmed" ? booking.pending_reschedule : null;
  if (inQueue && ((booking.status === "pending" && !booking.pending_reschedule) || proposal)) {
    return (
      <article>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-warm">{proposal ? t.rescheduleRequest : t.newRequest}</p>
          <span className="rounded-full bg-[#fff0d6] px-2 py-1 text-[10px] font-semibold text-[#80510f]">{t.statusPending}</span>
        </div>
        <h3 className="mt-4 text-base font-semibold text-ink [overflow-wrap:anywhere]">{booking.customer_name}</h3>
        {booking.customer_email && <p className="mt-1 text-xs text-ink-muted [overflow-wrap:anywhere]">{booking.customer_email}</p>}
        {booking.phone_number && <p className="mt-1 text-xs text-ink-muted">{t.phone}: <a className="text-brand-dark underline" href={`tel:${booking.phone_number}`}>{booking.phone_number}</a></p>}

        <dl className="mt-4 border-t border-line pt-4">
          <div>
            <dt className="text-xs text-ink-muted">{t.service}</dt>
            <dd className="mt-1 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{booking.service_name}</dd>
          </div>
          {proposal && (
            <div className="mt-4">
              <dt className="text-xs text-ink-muted">{t.currentTime}</dt>
              <dd className="mt-1 text-sm font-semibold text-ink">{formatSalonDateTime(booking.starts_at, language)}</dd>
            </div>
          )}
          <div className="mt-4 rounded-control bg-brand-soft p-3">
            <dt className="text-xs text-brand-dark">{proposal ? t.proposedTime : t.requestedTime}</dt>
            <dd className="mt-1 text-sm font-semibold text-ink">{formatSalonDateTime(proposal?.starts_at ?? booking.starts_at, language)}</dd>
          </div>
        </dl>
        {proposal && <p className="mt-3 text-xs leading-relaxed text-ink-muted">{t.currentStaysConfirmed}</p>}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className={primaryButton} disabled={busy} onClick={() => proposal ? onAcceptReschedule(proposal.id) : onAccept()}>{t.accept}</button>
          <button type="button" className={secondaryButton} disabled={busy} onClick={() => proposal ? onRejectReschedule(proposal.id) : onCancel()}>{t.reject}</button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
          <button type="button" className={quietButton} disabled={busy} onClick={() => setEditOpen(true)}>{t.editAction}</button>
          {proposal && <button type="button" className={`${quietButton} !text-[#9b3030]`} disabled={busy} onClick={onCancel}>{t.cancelAppointment}</button>}
        </div>
      </article>
    );
  }

  return (
    <article className="[&_h3]:mb-1 [&_h3]:text-[16px] [&_h3]:font-semibold [&_p]:my-1 [&_p]:text-[13px] [&_p]:leading-relaxed [&_p]:text-[#5c6e65] [&_p]:[overflow-wrap:anywhere]">
      <div className="flex justify-between gap-3 [&>div]:min-w-0 [&>button]:self-start">
        <div>
          <h3>{booking.customer_name}</h3>
          {booking.customer_email && <p>{booking.customer_email}</p>}
          {booking.phone_number && <p>{t.phone}: <a className="text-brand-dark underline" href={`tel:${booking.phone_number}`}>{booking.phone_number}</a></p>}
          <p>
            {booking.service_name} · {formatSalonDateTime(booking.starts_at, language)}
          </p>
          <span className={`inline-flex rounded-full px-[9px] py-1.5 text-[10px] font-bold ${booking.status === "confirmed" ? confirmedBadgeColors : "bg-[#fff0d6] text-[#80510f]"}`}>
            {booking.status === "pending"
              ? t.statusPending
              : booking.status === "confirmed"
                ? t.statusConfirmed
                : t.statusCancelled}
          </span>
        </div>
        {booking.status === "pending" && (
          <button className={primaryButton} disabled={busy} onClick={onAccept}>
            {t.accept}
          </button>
        )}
      </div>

      {booking.pending_reschedule && (
        <div className="mt-4 rounded-card border border-[#ead4ad] bg-[#fff8e9] p-3">
          <p>
            <strong>{t.reschedule}:</strong>{" "}
            {formatSalonDateTime(booking.pending_reschedule.starts_at, language)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className={primaryButton}
              disabled={busy}
              onClick={() => onAcceptReschedule(booking.pending_reschedule!.id)}
            >
              {t.accept}
            </button>
            <button
              className={secondaryButton}
              disabled={busy}
              onClick={() => onRejectReschedule(booking.pending_reschedule!.id)}
            >
              {t.reject}
            </button>
          </div>
        </div>
      )}

      {booking.status !== "cancelled" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className={secondaryButton}
            type="button"
            disabled={busy}
            onClick={() => setEditOpen(!editOpen)}
          >
            {t.editAction}
          </button>
          <button
            className={dangerButton}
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
