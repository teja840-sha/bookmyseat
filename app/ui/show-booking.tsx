"use client";

import { ArrowLeft, CalendarDays, Check, Clock3, MapPin, Ticket, UserRound } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import SignInForm from "./sign-in-form";
import { eventArtwork } from "./event-artwork";
import type { Seat } from "./booking-types";
import { readSampleBookings, SAMPLE_BOOKINGS_KEY, writeSampleBookings, type SampleBooking } from "./sample-bookings";

const SeatScene = lazy(() => import("./seat-scene"));

type Show = {
  id: string; slug: string; title: string; description: string; cancellation_policy: string; category: string | null; poster_url: string | null;
  venue_name: string; venue_address: string; city: string; starts_at: number; ends_at: number | null; doors_at: number | null; currency: string;
  status: string; preview_only: number; test_only: number; seat_map_version: number; max_seats_per_user: number; hold_seconds: number; queue_enabled: number; min_price_minor: number | null; available_count: number; service_fee_bps: number; gst_bps: number;
};
type QueueState = { state: "not_joined" | "waiting" | "admitted" | "checked_out"; admission_token?: string | null; admitted_until?: number; people_ahead?: number; poll_after_seconds?: number };
type HoldState = { id: string; status: string; expires_at: number; subtotal_minor?: number; fee_minor?: number; tax_minor?: number; total_minor: number; currency: string };
type RazorpayOrder = { key_id: string; order_id: string; amount: number; currency: string; hold_expires_at: number };

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string; amount: number; currency: string; name: string; description: string; order_id: string;
      prefill?: { email?: string };
      theme?: { color?: string };
      handler: (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => void;
      modal?: { ondismiss?: () => void };
    }) => { open: () => void };
  }
}

function apiError(payload: { error?: { message?: string } }, fallback: string) { return payload.error?.message ?? fallback; }
function dateTime(value: number) { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(value * 1000)); }
function price(value: number, currency: string) { return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(value / 100); }
function seatStatusLabel(status: Seat["status"]) { return status === "available" ? "available" : status === "held" ? "on hold" : "sold"; }

async function loadCheckoutScript() {
  if (window.Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) { existing.addEventListener("load", () => resolve(), { once: true }); existing.addEventListener("error", () => reject(new Error("Checkout could not be loaded.")), { once: true }); return; }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Checkout could not be loaded."));
    document.head.appendChild(script);
  });
}

export default function ShowBooking({ slug }: { slug: string }) {
  const [show, setShow] = useState<Show | null>(null);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [sampleBookings, setSampleBookings] = useState<SampleBooking[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"map" | "3d" | "pov">("map");
  const [sceneReset, setSceneReset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [posterFailed, setPosterFailed] = useState(false);
  const [accountEmail, setAccountEmail] = useState("");
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);
  const [signinOpen, setSigninOpen] = useState(false);
  const [hold, setHold] = useState<HoldState | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [sampleCheckoutOpen, setSampleCheckoutOpen] = useState(false);
  const [samplePaymentMethod, setSamplePaymentMethod] = useState<"upi" | "card">("upi");
  const [loadError, setLoadError] = useState("");

  const sampleBookedSeatIds = useMemo(() => new Set(sampleBookings.filter((booking) => booking.event_id === show?.id).flatMap((booking) => booking.seats.map((seat) => seat.id))), [sampleBookings, show?.id]);
  const visibleSeats = useMemo(() => seats.map((seat) => sampleBookedSeatIds.has(seat.id) ? { ...seat, status: "sold" as const } : seat), [seats, sampleBookedSeatIds]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("signin")) setSigninOpen(true);
  }, []);

  useEffect(() => {
    const sync = () => setSampleBookings(readSampleBookings());
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const refreshSeats = useCallback(async (eventSlug: string): Promise<Seat[] | null> => {
    const response = await fetch(`/api/events/${encodeURIComponent(eventSlug)}/seats`, { cache: "no-store" });
    if (!response.ok) return null;
    const payload = await response.json() as { seats: Seat[] };
    const latest = payload.seats ?? [];
    setSeats(latest);
    return latest;
  }, []);

  const refreshQueue = useCallback(async (eventSlug: string, join = false) => {
    const response = await fetch(`/api/events/${encodeURIComponent(eventSlug)}/queue`, { method: join ? "POST" : "GET", headers: join ? { "content-type": "application/json" } : {}, body: join ? "{}" : undefined, cache: "no-store" });
    const payload = await response.json() as QueueState & { error?: { message?: string }; code?: string };
    if (response.status === 401) { setSigninOpen(true); return null; }
    if (!response.ok) throw new Error(apiError(payload, "We couldn't check your place. Try again."));
    setQueue(payload);
    return payload;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setPosterFailed(false);
      try {
        const response = await fetch(`/api/events/${encodeURIComponent(slug)}`, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json() as { event?: Show; error?: { message?: string } };
        if (!response.ok || !payload.event) throw new Error(apiError(payload, "This show isn't available."));
        setShow(payload.event);
        const seatsResponse = await fetch(`/api/events/${encodeURIComponent(slug)}/seats`, { signal: controller.signal, cache: "no-store" });
        const seatsPayload = await seatsResponse.json() as { seats?: Seat[] };
        if (seatsResponse.ok) setSeats(seatsPayload.seats ?? []);
        if (!payload.event.preview_only) {
          const accountResponse = await fetch("/api/account", { signal: controller.signal, cache: "no-store" });
          if (accountResponse.ok) {
            const account = await accountResponse.json() as { customer?: { email?: string } };
            setAccountEmail(account.customer?.email ?? "");
            const current = await fetch(`/api/holds/active?event_id=${encodeURIComponent(payload.event.id)}`, { signal: controller.signal, cache: "no-store" });
            if (current.ok) {
              const active = await current.json() as { hold?: HoldState | null; seat_ids?: string[] };
              if (active.hold) { setHold(active.hold); setRemaining(Math.max(0, active.hold.expires_at - Math.floor(Date.now() / 1000))); setSelected(new Set(active.seat_ids ?? [])); }
            }
          }
        }
        if (payload.event.queue_enabled && !payload.event.preview_only) await refreshQueue(slug);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "This show isn't available.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [slug, refreshQueue]);

  useEffect(() => {
    if (!show) return;
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(`bms-event-${show.id}`) : null;
    const onMessage = () => { void refreshSeats(show.slug); };
    channel?.addEventListener("message", onMessage);
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void refreshSeats(show.slug); }, 8000);
    return () => { window.clearInterval(interval); channel?.close(); };
  }, [show, refreshSeats]);

  useEffect(() => {
    if (!show?.queue_enabled || !queue || !["waiting", "not_joined"].includes(queue.state)) return;
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void refreshQueue(slug).catch((error) => setMessage(error.message)); }, 5000);
    return () => window.clearInterval(interval);
  }, [show, queue, slug, refreshQueue]);

  useEffect(() => {
    if (!hold) return;
    const timer = window.setInterval(() => setRemaining(Math.max(0, hold.expires_at - Math.floor(Date.now() / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [hold]);

  useEffect(() => {
    if (!hold || remaining > 0) return;
    setHold(null);
    setSelected(new Set());
    setMessage("Your seat hold has expired. Choose available seats again.");
    if (show?.queue_enabled) setQueue({ state: "not_joined" });
    if (show) void refreshSeats(show.slug);
  }, [hold, remaining, show, refreshSeats]);

  useEffect(() => {
    if (hold) return;
    const available = new Set(visibleSeats.filter((seat) => seat.status === "available").map((seat) => seat.id));
    setSelected((current) => new Set([...current].filter((seatId) => available.has(seatId))));
  }, [visibleSeats, hold]);

  const selectedSeats = useMemo(() => visibleSeats.filter((seat) => selected.has(seat.id)), [visibleSeats, selected]);
  const seatRows = useMemo(() => {
    const rows = new Map<string, Seat[]>();
    for (const seat of visibleSeats) {
      if (!rows.has(seat.row_label)) rows.set(seat.row_label, []);
      rows.get(seat.row_label)!.push(seat);
    }
    for (const row of rows.values()) row.sort((a, b) => a.seat_number - b.seat_number);
    return [...rows.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [visibleSeats]);
  const priceTiers = useMemo(() => {
    const tiers = new Map<string, { name: string; price: number; currency: string; firstRow: string; lastRow: string }>();
    for (const [row, rowSeats] of seatRows) {
      const seat = rowSeats[0];
      if (!seat) continue;
      const existing = tiers.get(seat.section_name);
      if (existing) { existing.lastRow = row; existing.price = Math.min(existing.price, ...rowSeats.map((item) => item.price_minor)); }
      else tiers.set(seat.section_name, { name: seat.section_name, price: Math.min(...rowSeats.map((item) => item.price_minor)), currency: seat.currency, firstRow: row, lastRow: row });
    }
    return [...tiers.values()].sort((a, b) => a.firstRow.localeCompare(b.firstRow, undefined, { numeric: true }));
  }, [seatRows]);
  const mapLayout = useMemo(() => {
    if (!visibleSeats.length) return { width: 900, height: 670, positions: new Map<string, { left: number; top: number }>(), rowLabels: new Map<string, number>() };
    const minX = Math.min(...visibleSeats.map((seat) => seat.x));
    const maxX = Math.max(...visibleSeats.map((seat) => seat.x));
    const minY = Math.min(...visibleSeats.map((seat) => seat.y));
    const maxY = Math.max(...visibleSeats.map((seat) => seat.y));
    const left = 112;
    const top = 142;
    const xScale = 24;
    const yScale = 18;
    const positions = new Map(visibleSeats.map((seat) => [seat.id, { left: left + (seat.x - minX) * xScale, top: top + (seat.y - minY) * yScale }]));
    const rowLabels = new Map(seatRows.map(([row, rowSeats]) => [row, top + ((rowSeats.reduce((sum, seat) => sum + seat.y, 0) / rowSeats.length) - minY) * yScale]));
    return { width: left * 2 + (maxX - minX) * xScale, height: top + (maxY - minY) * yScale + 44, positions, rowLabels };
  }, [visibleSeats, seatRows]);
  const subtotal = selectedSeats.reduce((sum, seat) => sum + seat.price_minor, 0);
  const fee = show ? Math.floor(subtotal * show.service_fee_bps / 10000) : 0;
  const tax = show ? Math.floor(fee * show.gst_bps / 10000) : 0;
  const total = hold?.total_minor ?? subtotal + fee + tax;
  const subtotalDisplay = hold?.subtotal_minor ?? subtotal;
  const feeDisplay = hold?.fee_minor ?? fee;
  const taxDisplay = hold?.tax_minor ?? tax;
  const inQueue = Boolean(show?.queue_enabled && queue && queue.state !== "admitted" && queue.state !== "checked_out");

  const toggleSeat = (seatId: string) => {
    if (hold || queue?.state === "waiting") return;
    const seat = visibleSeats.find((item) => item.id === seatId);
    if (!seat || seat.status !== "available") return;
    setMessage("");
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(seatId)) next.delete(seatId);
      else if (next.size < 10) next.add(seatId);
      else setMessage("You can choose up to 10 seats for one show.");
      return next;
    });
  };

  async function enterQueue() {
    if (!accountEmail) { setSigninOpen(true); return; }
    setQueueBusy(true); setMessage("");
    try { await refreshQueue(slug, true); }
    catch (error) { setMessage(error instanceof Error ? error.message : "We couldn't join the queue. Try again."); }
    finally { setQueueBusy(false); }
  }

  async function completeSampleBooking() {
    if (!show?.preview_only || selectedSeats.length === 0) return;
    setBusy(true);
    setMessage("");
    const booking: SampleBooking = {
      id: crypto.randomUUID(), event_id: show.id, slug: show.slug, title: show.title,
      venue_name: show.venue_name, city: show.city, starts_at: show.starts_at, ends_at: show.ends_at,
      currency: show.currency, subtotal_minor: subtotal, fee_minor: fee, tax_minor: tax,
      total_minor: total, payment_method: samplePaymentMethod, created_at: Math.floor(Date.now() / 1000),
      seats: selectedSeats.map((seat) => ({ id: seat.id, section_name: seat.section_name, row_label: seat.row_label, seat_number: seat.seat_number, price_minor: seat.price_minor })),
    };
    const save = () => {
      const current = readSampleBookings();
      const occupied = new Set(current.filter((item) => item.event_id === show.id).flatMap((item) => item.seats.map((seat) => seat.id)));
      if (booking.seats.some((seat) => occupied.has(seat.id))) throw new Error("One of those seats was just booked in another tab. Choose again.");
      writeSampleBookings([...current, booking]);
    };
    try {
      if (navigator.locks) await navigator.locks.request("bookmyseat-sample-bookings", { mode: "exclusive" }, save);
      else save();
      const updated = readSampleBookings();
      setSampleBookings(updated);
      setSelected(new Set());
      setSampleCheckoutOpen(false);
      setBookingId(booking.id);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "This booking couldn't be saved on this device.");
    } finally { setBusy(false); }
  }

  async function continueToPayment() {
    if (show?.preview_only) { setSampleCheckoutOpen(true); return; }
    if (!show || selected.size === 0) return;
    if (!accountEmail) { setSigninOpen(true); return; }
    setBusy(true); setMessage("");
    let currentHold: HoldState | null = hold;
    try {
      if (!currentHold) {
        const seatKey = [...selected].sort().join(",");
        const storageKey = `bms-idempotency:${show.id}:${seatKey}`;
        let idempotencyKey = sessionStorage.getItem(storageKey);
        if (!idempotencyKey) { idempotencyKey = crypto.randomUUID(); sessionStorage.setItem(storageKey, idempotencyKey); }
        const requestHold = (key: string) => fetch("/api/holds", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key, ...(queue?.admission_token ? { "x-bookmyseat-admission": queue.admission_token } : {}) }, body: JSON.stringify({ event_id: show.id, seat_ids: [...selected], seat_map_version: show.seat_map_version }) });
        let response = await requestHold(idempotencyKey);
        let payload = await response.json() as { hold?: HoldState; booking?: { id: string }; free?: boolean; error?: { code?: string; message?: string } };
        if (payload.error?.code === "hold_expired") {
          sessionStorage.removeItem(storageKey);
          const latestSeats = await refreshSeats(show.slug);
          const stillAvailable = latestSeats && [...selected].every((seatId) => latestSeats.some((seat) => seat.id === seatId && seat.status === "available"));
          if (!stillAvailable) throw new Error("One or more seats were just taken. Choose available seats again.");
          idempotencyKey = crypto.randomUUID();
          sessionStorage.setItem(storageKey, idempotencyKey);
          response = await requestHold(idempotencyKey);
          payload = await response.json() as typeof payload;
        }
        if (!response.ok || !payload.hold) {
          if (payload.error?.code === "active_hold_exists") setMessage("These seats are already held in another tab. Switch back to that tab to finish or release them.");
          else throw new Error(apiError(payload, "Those seats couldn't be held."));
          await refreshSeats(show.slug);
          return;
        }
        if (payload.booking) {
          setBookingId(payload.booking.id);
          setHold(null);
          setSelected(new Set());
          setMessage("");
          if (show.queue_enabled) setQueue({ state: "not_joined" });
          await refreshSeats(show.slug);
          return;
        }
        currentHold = payload.hold;
        setHold(currentHold);
        setRemaining(Math.max(0, currentHold.expires_at - Math.floor(Date.now() / 1000)));
        if (typeof BroadcastChannel !== "undefined") { const channel = new BroadcastChannel(`bms-event-${show.id}`); channel.postMessage({ type: "hold-created" }); channel.close(); }
        await refreshSeats(show.slug);
      }
      const orderResponse = await fetch("/api/payments/razorpay/order", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hold_id: currentHold.id }) });
      const orderPayload = await orderResponse.json() as RazorpayOrder & { error?: { message?: string } };
      if (!orderResponse.ok || !orderPayload.order_id) throw new Error(apiError(orderPayload, "Payment isn't available right now."));
      await loadCheckoutScript();
      if (!window.Razorpay) throw new Error("Secure checkout couldn't be loaded. Your seats are still held for a few minutes.");
      const checkout = new window.Razorpay({
        key: orderPayload.key_id, amount: orderPayload.amount, currency: orderPayload.currency, name: "BookMySeat",
        description: `${show.title} · ${selectedSeats.length} ${selectedSeats.length === 1 ? "seat" : "seats"}`, order_id: orderPayload.order_id,
        prefill: accountEmail ? { email: accountEmail } : undefined, theme: { color: "#d9583b" },
        handler: (result) => { void verifyPayment(currentHold!, result); },
        modal: { ondismiss: () => { setBusy(false); setMessage("Your seats are still held. You can finish payment before the timer runs out."); } },
      });
      checkout.open();
    } catch (error) { setMessage(error instanceof Error ? error.message : "We couldn't start checkout. Your seats remain held until the timer runs out."); }
    finally { setBusy(false); }
  }

  async function verifyPayment(currentHold: HoldState, result: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) {
    setBusy(true); setMessage("Checking your payment securely…");
    try {
      const response = await fetch("/api/payments/razorpay/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hold_id: currentHold.id, ...result }) });
      const payload = await response.json() as { confirmed?: boolean; booking?: { id: string }; error?: { message?: string; code?: string } };
      if (payload.confirmed && payload.booking) { setBookingId(payload.booking.id); setHold(null); if (show?.queue_enabled) setQueue({ state: "not_joined" }); setMessage(""); return; }
      if (payload.error?.code === "payment_status_pending" || payload.error?.code === "late_payment_review") {
        setMessage(payload.error.message ?? "We’re confirming your payment.");
        void pollBooking(currentHold.id);
        return;
      }
      throw new Error(apiError(payload, "We couldn't verify the payment yet."));
    } catch (error) { setMessage(error instanceof Error ? error.message : "We couldn't verify the payment yet."); }
    finally { setBusy(false); }
  }

  async function pollBooking(holdId: string) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      const response = await fetch(`/api/holds/${encodeURIComponent(holdId)}`, { cache: "no-store" });
      if (!response.ok) continue;
      const result = await response.json() as { status?: string; booking?: { id: string } };
      if (result.booking) { setBookingId(result.booking.id); setHold(null); if (show?.queue_enabled) setQueue({ state: "not_joined" }); setMessage(""); return; }
      if (result.status === "payment_review") { setMessage("Your payment arrived after the seat hold expired. We’re submitting a refund and will update this booking here."); return; }
    }
    setMessage("Your payment is still being confirmed. Check My tickets in a moment; you won’t be charged twice by refreshing this page.");
  }

  async function releaseSeats() {
    if (!hold) return;
    setBusy(true);
    try { await fetch(`/api/holds/${encodeURIComponent(hold.id)}`, { method: "DELETE" }); setHold(null); setSelected(new Set()); if (show?.queue_enabled) setQueue({ state: "not_joined" }); setMessage("Your seats were released."); await refreshSeats(slug); }
    finally { setBusy(false); }
  }


  if (loading) return <main className="site-shell"><header className="topbar"><a href="/" className="wordmark"><span className="wordmark-mark"><Ticket size={19} /></span><span>bookmyseat</span></a></header><div className="show-loading" /></main>;
  if (loadError || !show) return <main className="site-shell"><header className="topbar"><a href="/" className="wordmark"><span className="wordmark-mark"><Ticket size={19} /></span><span>bookmyseat</span></a></header><div className="empty-state show-unavailable"><h3>{loadError || "This show isn't available."}</h3><p>Head back to the shows in your city.</p><a className="primary-button" href="/">Browse shows</a></div></main>;

  return <main className="site-shell booking-shell">
    <header className="topbar booking-topbar">
      <a href="/" className="wordmark"><span className="wordmark-mark"><Ticket size={19} /></span><span>bookmyseat</span></a>
      <div className="topbar-actions"><a href="/tickets" className="nav-link"><Ticket size={17} /><span>My tickets</span></a><a href="/account" className="account-button" aria-label="Your account"><UserRound size={18} /></a></div>
    </header>

    <a href="/" className="back-link"><ArrowLeft size={16} /> All shows</a>
    {show.preview_only ? <p className="preview-disclaimer show-preview-disclaimer" role="status">Preview only — not a real booking or payment. Please do not pay.</p> : null}
    <section className="show-heading">
        <div className="show-heading-copy"><p className="eyebrow">{show.category ?? "Live event"} · {show.city}</p><h1>{show.title}</h1><p className="show-description">{show.description}</p><div className="show-meta"><span><CalendarDays size={17} />{dateTime(show.starts_at)}</span><span><MapPin size={17} />{show.venue_name}{show.venue_address ? ` · ${show.venue_address}` : ""}</span></div></div>
      <div className="show-poster"><img src={show.poster_url && !posterFailed ? show.poster_url : eventArtwork(show.category)} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => { if (show.poster_url && !posterFailed) setPosterFailed(true); }} /></div>
    </section>

    {show.queue_enabled && queue?.state !== "admitted" && queue?.state !== "checked_out" ? <section className="queue-card">
      <div className="queue-art" aria-hidden="true"><span /><span /><span /><span /><span /></div>
      {!accountEmail ? <><p className="eyebrow">Tickets are in high demand</p><h2>Sign in to take your place.</h2><p>We’ll keep your place here while seats become available.</p><button className="primary-button" onClick={() => setSigninOpen(true)}>Sign in</button></> : queue?.state === "waiting" ? <><p className="eyebrow">Tickets are in high demand</p><h2>You’re in the queue.</h2><p>{queue.people_ahead === 0 ? "You’re next. We’ll bring you in as soon as seats open up." : `${queue.people_ahead ?? "A few"} people ahead of you. Keep this page open and we’ll let you know when it’s your turn.`}</p><span className="queue-live"><i /> Your place is saved</span></> : <><p className="eyebrow">Tickets are in high demand</p><h2>Get ready to choose your seats.</h2><p>When your turn comes, you’ll have a few minutes to pick seats and check out.</p><button className="primary-button" disabled={queueBusy} onClick={() => void enterQueue()}>{queueBusy ? "Joining…" : "Join the queue"}</button></>}
    </section> : show.queue_enabled && queue?.state === "checked_out" && !hold ? <section className="queue-card"><p className="eyebrow">Your booking</p><h2>Your seats are held.</h2><p>Open My tickets or return to the tab where you chose your seats.</p><a className="primary-button" href="/tickets">View my tickets</a></section> : <>
      <section className="seat-picker-section">
        <div className="seat-picker-title"><div><p className="eyebrow">Choose your seats</p><h2>Seating plan</h2><p className="seat-limit">Up to {show.max_seats_per_user} seats per booking</p></div><div className="seat-view-tools"><div className="map-view-toggle" role="group" aria-label="Choose how to view seats"><button type="button" className={view === "map" ? "selected" : ""} aria-pressed={view === "map"} onClick={() => setView("map")}>2D seat map</button><button type="button" className={view === "3d" ? "selected" : ""} aria-pressed={view === "3d"} disabled={!visibleSeats.length} onClick={() => setView("3d")}>3D overview</button><button type="button" className={view === "pov" ? "selected" : ""} aria-pressed={view === "pov"} disabled={!visibleSeats.length} onClick={() => setView("pov")}>Seat view</button></div>{view !== "map" && <button type="button" className="scene-reset" onClick={() => setSceneReset((value) => value + 1)}>Reset view</button>}</div></div>
        <div className="seat-legend" aria-label="Seat availability"><span><i className="legend-available" />Available</span><span><i className="legend-selected" />Selected</span><span><i className="legend-held" />On hold</span><span><i className="legend-sold" />Sold</span>{visibleSeats.some((seat) => seat.accessible) && <span><i className="legend-accessible" />Accessible</span>}</div>
        {view !== "map" ? <Suspense fallback={<div className="map-loading" role="status">Loading the 3D seat view…</div>}><SeatScene key={sceneReset} seats={visibleSeats} selected={selected} onToggle={toggleSeat} mode={view} /></Suspense> : <div className="seat-map-panel">
          <div className="seat-map-scroll" role="region" aria-label="Scrollable seating plan" tabIndex={0}>
          <div className="seat-price-tiers" aria-label="Prices by section">{priceTiers.map((tier) => <div key={tier.name}><strong>{tier.name}</strong><span>Rows {tier.firstRow}–{tier.lastRow}</span><b>From {price(tier.price, tier.currency)}</b></div>)}</div>
          <div className="amphi-layout" role="group" aria-label="Auditorium seat map" style={{ width: `${mapLayout.width}px`, height: `${mapLayout.height}px` }}>
            <div className="stage-label">STAGE</div>
            <div className="amphi-floor" aria-hidden="true" />
            {seatRows.map(([row]) => <span className="amphi-row-label" key={row} style={{ top: `${mapLayout.rowLabels.get(row) ?? 0}px` }}>{row}</span>)}
            {visibleSeats.map((seat) => {
              const position = mapLayout.positions.get(seat.id) ?? { left: 0, top: 0 };
              return <button type="button" key={seat.id} disabled={seat.status !== "available" || Boolean(hold)} className={`seat-dot ${seat.status} ${selected.has(seat.id) ? "chosen" : ""} ${seat.accessible ? "accessible" : ""}`} style={{ left: `${position.left}px`, top: `${position.top}px` }} aria-pressed={selected.has(seat.id)} aria-label={`${seat.section_name}, row ${seat.row_label}, seat ${seat.seat_number}, ${seat.status === "available" ? price(seat.price_minor, seat.currency) : seatStatusLabel(seat.status)}${seat.accessible ? ", accessible seat" : ""}`} onClick={() => toggleSeat(seat.id)} title={`${seat.section_name} · ${seat.row_label}${seat.seat_number} · ${seat.status === "available" ? price(seat.price_minor, seat.currency) : seatStatusLabel(seat.status)}${seat.accessible ? " · accessible" : ""}`}>{seat.seat_number}</button>;
            })}
          </div>
          </div>
          {visibleSeats.length === 0 && <div className="empty-seat-map"><p>Seat details aren’t available yet.</p></div>}
        </div>}
        <p className="map-help">{show.preview_only ? "Choose seats, then review your booking." : show.available_count === 0 ? "No seats are available at the moment. Check back later in case a hold expires." : view === "pov" ? "A seat-level view toward the stage. Drag to look around; scroll to adjust your view." : view === "3d" ? "Drag to rotate the auditorium; scroll to zoom. Your selection stays in sync with the seat map." : "Scroll across the bowl to see every section. Select up to 10 seats; they’re reserved when you continue."}</p>
      </section>
      <details className="policy-panel"><summary>Cancellation and refund policy</summary><p>{show.cancellation_policy || "The organizer has not added a cancellation policy yet. Ticket sales are paused until they do."}</p></details>

      <aside className={`checkout-bar${show.test_only ? " test-checkout-bar" : ""}`}>
        <div className="checkout-seats"><strong>{selected.size ? `${selected.size} ${selected.size === 1 ? "seat" : "seats"} selected` : "Choose your seats"}</strong><span>{selectedSeats.map((seat) => `${seat.row_label}${seat.seat_number}`).join(", ") || "Up to 10 per booking"}</span></div>
        <div className="checkout-price"><span>Total</span><strong>{price(total, show.currency)}</strong><details className="checkout-breakdown"><summary>Price details</summary><div><span>Tickets</span><span>{price(subtotalDisplay, show.currency)}</span></div><div><span>Service fee</span><span>{price(feeDisplay, show.currency)}</span></div>{taxDisplay > 0 && <div><span>Tax on fee</span><span>{price(taxDisplay, show.currency)}</span></div>}</details></div>
        <button className="primary-button checkout-button" disabled={selected.size === 0 || busy || (Boolean(hold) && remaining <= 0) || (Boolean(show.queue_enabled) && queue?.state !== "admitted")} onClick={() => void continueToPayment()}>{busy ? "Please wait…" : show.preview_only ? "Review booking" : hold ? remaining <= 0 ? "Hold expired" : "Continue to payment" : show.available_count === 0 ? "No seats available" : "Continue"}</button>
        {show.test_only && <div className="test-checkout-notice" role="note"><strong>Test payment details</strong><p>Card: Visa <code>4100 2800 0000 1007</code>, any future expiry and CVV. If prompted, enter any 4–10 digit OTP and choose Success. UPI: enter <code>success@razorpay</code>.</p><span>No real money is charged. This test booking is not valid for entry.</span></div>}
      </aside>
    </>}

    {hold && !bookingId && <section className="hold-notice"><div className="hold-clock"><Clock3 size={18} /><span>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</span></div><div><strong>Your seats are held for you.</strong><p>Finish payment before the timer runs out.</p></div><button className="text-button" disabled={busy} onClick={() => void releaseSeats()}>Release seats</button></section>}
    {message && <div className="booking-message" role="status">{message}</div>}
    {bookingId && <div className="booking-success" role="status"><span><Check size={20} /></span><div><strong>{show.test_only ? "Test payment received" : show.preview_only ? "Booking saved" : "You’re going."}</strong><p>{show.test_only ? "This test booking isn’t a real ticket and can’t be used for entry." : show.preview_only ? "Saved on this device. Preview only—not a real booking or ticket for entry." : "Your booking is confirmed."}</p></div><a className="primary-button" href="/tickets">View tickets</a></div>}
    {sampleCheckoutOpen && show.preview_only && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setSampleCheckoutOpen(false); }}><section className="signin-modal sample-checkout-modal" role="dialog" aria-modal="true" aria-labelledby="sample-checkout-title"><button className="modal-close" type="button" onClick={() => setSampleCheckoutOpen(false)} aria-label="Close booking review">×</button><p className="eyebrow">Review booking</p><h2 id="sample-checkout-title">Your seats</h2><div className="sample-checkout-seats">{selectedSeats.map((seat) => <div key={seat.id}><span>{seat.section_name} · {seat.row_label}{seat.seat_number}</span><strong>{price(seat.price_minor, show.currency)}</strong></div>)}</div><div className="sample-checkout-total"><span>Total</span><strong>{price(total, show.currency)}</strong></div><p className="sample-payment-heading">Choose a payment method</p><div className="sample-payment-options" role="group" aria-label="Payment method"><button type="button" className={samplePaymentMethod === "upi" ? "selected" : ""} aria-pressed={samplePaymentMethod === "upi"} onClick={() => setSamplePaymentMethod("upi")}>UPI</button><button type="button" className={samplePaymentMethod === "card" ? "selected" : ""} aria-pressed={samplePaymentMethod === "card"} onClick={() => setSamplePaymentMethod("card")}>Card</button></div><p className="sample-checkout-disclaimer">Preview only — this isn’t a real booking or payment. Please do not pay.</p><button className="primary-button sample-complete-button" type="button" disabled={busy || selectedSeats.length === 0} onClick={() => void completeSampleBooking()}>{busy ? "Saving…" : selectedSeats.length ? "Confirm booking" : "Choose your seats again"}</button></section></div>}
    {signinOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSigninOpen(false); }}><section className="signin-modal" role="dialog" aria-modal="true" aria-labelledby="signin-title"><button className="modal-close" onClick={() => setSigninOpen(false)} aria-label="Close sign in">×</button><SignInForm returnTo={`/shows/${encodeURIComponent(slug)}`} /></section></div>}
    <footer className="site-footer"><span>bookmyseat</span><span>Good nights, made easy.</span><a href="/for-organizers">For organizers</a></footer>
  </main>;
}
