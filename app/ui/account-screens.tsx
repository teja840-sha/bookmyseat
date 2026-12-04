"use client";

import { ArrowLeft, CalendarDays, Printer, Ticket, UserRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import SignInForm from "./sign-in-form";
import { readSampleBookings, sampleBookingTickets } from "./sample-bookings";

type TicketItem = { booking_id: string; booking_status: string; currency: string; total_minor: number; created_at: number; slug: string; title: string; venue_name: string; city: string; starts_at: number; ends_at: number | null; ticket_id: string; ticket_status: string; valid_until: number; section_name: string; row_label: string; seat_number: number; qr_token: string | null; is_sample_local?: boolean };
type HistoryFilter = "upcoming" | "past" | "all";

function showDate(value: number) { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value * 1000)); }
function money(value: number, currency: string) { return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(value / 100); }

export default function AccountScreen({ tickets = false }: { tickets?: boolean }) {
  const [email, setEmail] = useState("");
  const [items, setItems] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("upcoming");

  const bookings = useMemo(() => {
    const grouped = new Map<string, { booking_id: string; booking_status: string; currency: string; total_minor: number; slug: string; title: string; venue_name: string; city: string; starts_at: number; ends_at: number | null; seats: TicketItem[] }>();
    for (const ticket of items) {
      if (!grouped.has(ticket.booking_id)) grouped.set(ticket.booking_id, { booking_id: ticket.booking_id, booking_status: ticket.booking_status, currency: ticket.currency, total_minor: ticket.total_minor, slug: ticket.slug, title: ticket.title, venue_name: ticket.venue_name, city: ticket.city, starts_at: ticket.starts_at, ends_at: ticket.ends_at, seats: [] });
      grouped.get(ticket.booking_id)!.seats.push(ticket);
    }
    return [...grouped.values()];
  }, [items]);
  const visibleBookings = useMemo(() => bookings.filter((booking) => historyFilter === "all" || (historyFilter === "upcoming" ? booking.starts_at * 1000 >= Date.now() : booking.starts_at * 1000 < Date.now())), [bookings, historyFilter]);

  function addToCalendar(booking: (typeof bookings)[number]) {
    const start = new Date(booking.starts_at * 1000);
    const utc = (date: Date) => date.toISOString().replaceAll("-", "").replaceAll(":", "").replace(/\.\d{3}Z$/, "Z");
    const safe = (value: string) => value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n");
    const content = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BookMySeat//Tickets//EN", "BEGIN:VEVENT", `UID:${booking.booking_id}@bookmyseat`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(start)}`, ...(booking.ends_at ? [`DTEND:${utc(new Date(booking.ends_at * 1000))}`] : []), `SUMMARY:${safe(booking.title)}`, `LOCATION:${safe(`${booking.venue_name}, ${booking.city}`)}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${booking.slug}.ics`; anchor.click(); URL.revokeObjectURL(url);
  }

  useEffect(() => {
    let cancelled = false;
    const pending = items.filter((ticket) => ticket.qr_token && !qrImages[ticket.ticket_id]);
    if (!pending.length) return () => { cancelled = true; };
    Promise.all(pending.map(async (ticket) => [ticket.ticket_id, await QRCode.toDataURL(ticket.qr_token!, { width: 160, margin: 1, color: { dark: "#17352d", light: "#ffffff" }, errorCorrectionLevel: "Q" })] as const))
      .then((entries) => { if (!cancelled) setQrImages((current) => ({ ...current, ...Object.fromEntries(entries) })); })
      .catch(() => { if (!cancelled) setError("Some ticket codes couldn't be displayed. Refresh this page to try again."); });
    return () => { cancelled = true; };
  }, [items, qrImages]);

  async function load() {
    setLoading(true); setError("");
    const localTickets = tickets ? sampleBookingTickets(readSampleBookings()) as TicketItem[] : [];
    if (tickets) setItems(localTickets);
    try {
      const accountResponse = await fetch("/api/account", { cache: "no-store" });
      if (!accountResponse.ok) { setEmail(""); setItems(localTickets); return; }
      const account = await accountResponse.json() as { customer?: { email?: string } };
      setEmail(account.customer?.email ?? "");
      if (tickets) {
        const ticketResponse = await fetch("/api/tickets", { cache: "no-store" });
        const body = await ticketResponse.json() as { tickets?: TicketItem[]; error?: { message?: string } };
        if (!ticketResponse.ok) throw new Error(body.error?.message ?? "Tickets couldn't be loaded.");
        setItems([...(body.tickets ?? []), ...localTickets]);
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Something went wrong."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [tickets]);
  useEffect(() => {
    if (!tickets) return;
    const syncSampleTickets = (event: StorageEvent) => {
      if (event.key !== null && event.key !== "bookmyseat:sample-bookings:v1") return;
      setItems((current) => [...current.filter((ticket) => !ticket.is_sample_local), ...sampleBookingTickets(readSampleBookings()) as TicketItem[]]);
    };
    window.addEventListener("storage", syncSampleTickets);
    return () => window.removeEventListener("storage", syncSampleTickets);
  }, [tickets]);

  async function signOut() { await fetch("/api/auth/sign-out", { method: "POST" }); setEmail(""); setItems(tickets ? sampleBookingTickets(readSampleBookings()) as TicketItem[] : []); }

  return <main className="site-shell account-shell">
    <header className="topbar"><a href="/" className="wordmark"><span className="wordmark-mark"><Ticket size={19} /></span><span>bookmyseat</span></a><div className="topbar-actions"><a href="/tickets" className="nav-link"><Ticket size={17} /><span>My tickets</span></a><a href="/account" className="account-button" aria-label="Your account"><UserRound size={18} /></a></div></header>
    <a href="/" className="back-link"><ArrowLeft size={16} /> Back to shows</a>
    {!loading && (email || (tickets && bookings.length > 0)) && <section className="account-heading"><p className="eyebrow">{tickets ? "Your plans" : "Your account"}</p><h1>{tickets ? "My tickets" : "Account"}</h1><p>{tickets ? "Your bookings, all in one place." : "Your bookings, all in one place."}</p></section>}
    {loading ? <div className="account-loading" /> : !email && !(tickets && bookings.length > 0) ? <section className="account-auth-layout">
      <div className="account-auth-story"><h1>{tickets ? <>Your tickets,<br /><em>all together.</em></> : <>Your bookings,<br /><em>all together.</em></>}</h1><p>{tickets ? "Sign in to find every booking and entry pass in one place." : "Sign in to see your bookings, seats and tickets."}</p>
        <div className="account-seat-art" aria-hidden="true"><div className="account-seat-glow" /><span className="account-stage-line" /><div className="account-seat-row account-seat-row-a">{Array.from({ length: 7 }, (_, index) => <i key={index} />)}</div><div className="account-seat-row account-seat-row-b">{Array.from({ length: 9 }, (_, index) => <i key={index} />)}</div><div className="account-seat-row account-seat-row-c">{Array.from({ length: 11 }, (_, index) => <i key={index} />)}</div></div>
      </div>
      <section className="account-panel auth-panel"><SignInForm returnTo={tickets ? "/tickets" : "/account"} /></section>
    </section> : tickets ? <>
      {error && <p className="form-error" role="alert">{error}</p>}
      {bookings.length ? <><div className="history-tabs" role="tablist" aria-label="Ticket history">{(["upcoming", "past", "all"] as const).map((filter) => <button key={filter} role="tab" aria-selected={historyFilter === filter} className={historyFilter === filter ? "active" : ""} onClick={() => setHistoryFilter(filter)}>{filter === "upcoming" ? "Upcoming" : filter === "past" ? "Past shows" : "All tickets"}</button>)}</div><div className="ticket-list">{visibleBookings.map((booking) => <article className="ticket-card" key={booking.booking_id}>
        <header className="ticket-card-header"><div><p className="ticket-event-date"><CalendarDays size={15} />{showDate(booking.starts_at)}</p><h2>{booking.title}</h2><p>{booking.venue_name} · {booking.city}</p>{booking.booking_status === "test_confirmed" ? <p className="test-booking-notice">Test payment only. This isn’t an entry ticket.</p> : booking.seats.some((seat) => seat.is_sample_local) && <p className="sample-ticket-notice">Preview only — not a real booking or entry ticket. No payment taken.</p>}</div><div className="ticket-card-side"><strong>{money(booking.total_minor, booking.currency)}</strong>{booking.seats.some((seat) => seat.is_sample_local) && <small>Preview total · not charged</small>}<span className={`booking-status ${booking.booking_status === "test_confirmed" || booking.seats.some((seat) => seat.is_sample_local) ? "sample" : booking.booking_status}`}>{booking.booking_status === "test_confirmed" ? "Test only" : booking.seats.some((seat) => seat.is_sample_local) ? "Preview booking" : booking.booking_status === "confirmed" ? "Confirmed" : booking.booking_status.replaceAll("_", " ")}</span><a href={`/shows/${encodeURIComponent(booking.slug)}`} className="ticket-detail-link">Show details</a><button className="calendar-button" onClick={() => addToCalendar(booking)}><CalendarDays size={14} /> Add to calendar</button></div></header>
        <div className="ticket-seat-list">{booking.seats.map((seat) => <div className="issued-ticket" key={seat.ticket_id}>
          {booking.booking_status === "test_confirmed" || seat.is_sample_local ? <div className="ticket-qr ticket-qr-pending sample-ticket-mark"><Ticket size={20} /></div> : qrImages[seat.ticket_id] ? <img className="ticket-qr" src={qrImages[seat.ticket_id]} alt={`Entry QR code for ${seat.section_name}, row ${seat.row_label}, seat ${seat.seat_number}`} /> : <div className="ticket-qr ticket-qr-pending"><Ticket size={20} /></div>}
          <div className="issued-ticket-details"><span className="eyebrow">{seat.section_name}</span><strong>Row {seat.row_label} · Seat {seat.seat_number}</strong><span className={`booking-status ${booking.booking_status === "test_confirmed" || seat.is_sample_local ? "sample" : seat.ticket_status}`}>{booking.booking_status === "test_confirmed" ? "Test only" : seat.is_sample_local ? "Preview only" : seat.ticket_status === "valid" ? "Ready to scan" : seat.ticket_status.replaceAll("_", " ")}</span><small>{booking.booking_status === "test_confirmed" ? "No entry QR issued" : seat.is_sample_local ? "Saved only on this device" : `Ticket ${seat.ticket_id.slice(-8).toUpperCase()}`}</small></div>
        </div>)}</div>
        <button className="ticket-print" onClick={() => window.print()}><Printer size={15} /> Print tickets</button>
      </article>)}</div>{visibleBookings.length === 0 && <div className="history-empty">No {historyFilter === "upcoming" ? "upcoming" : "past"} shows in your tickets.</div>}</> : <div className="empty-state"><div className="empty-icon"><Ticket size={23} /></div><h3>No tickets yet.</h3><p>When you book a show, it’ll appear here.</p><a href="/" className="text-button">Find a show</a></div>}
      {email && <div className="account-signed-in"><span>Signed in as <strong>{email}</strong></span><button className="text-button" onClick={() => void signOut()}>Sign out</button></div>}
    </> : <section className="account-panel profile-panel"><div className="profile-avatar"><UserRound size={22} /></div><div><p className="eyebrow">Signed in as</p><h2>{email}</h2><p>Your booking details and tickets are linked to this address.</p></div><div className="profile-actions"><a className="primary-button" href="/tickets">View my tickets</a><button className="text-button" onClick={() => void signOut()}>Sign out</button></div></section>}
    <footer className="site-footer"><span>bookmyseat</span><span>Good nights, made easy.</span><a href="/for-organizers">For organizers</a></footer>
  </main>;
}
