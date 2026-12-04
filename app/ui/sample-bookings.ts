export const SAMPLE_BOOKINGS_KEY = "bookmyseat:sample-bookings:v1";

export type SampleBooking = {
  id: string;
  event_id: string;
  slug: string;
  title: string;
  venue_name: string;
  city: string;
  starts_at: number;
  ends_at: number | null;
  currency: string;
  subtotal_minor: number;
  fee_minor: number;
  tax_minor: number;
  total_minor: number;
  payment_method: "upi" | "card";
  created_at: number;
  seats: Array<{ id: string; section_name: string; row_label: string; seat_number: number; price_minor: number }>;
};

export function readSampleBookings(): SampleBooking[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SAMPLE_BOOKINGS_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((booking): booking is SampleBooking => {
      if (!booking || typeof booking !== "object") return false;
      const item = booking as Partial<SampleBooking>;
      return typeof item.id === "string" && typeof item.event_id === "string" &&
        typeof item.slug === "string" && typeof item.title === "string" &&
        typeof item.venue_name === "string" && typeof item.city === "string" &&
        typeof item.starts_at === "number" && (item.ends_at === null || typeof item.ends_at === "number") &&
        typeof item.created_at === "number" && typeof item.currency === "string" &&
        typeof item.total_minor === "number" && Array.isArray(item.seats) &&
        item.seats.every((seat) => Boolean(seat && typeof seat.id === "string" && typeof seat.section_name === "string" && typeof seat.row_label === "string" && typeof seat.seat_number === "number" && typeof seat.price_minor === "number"));
    });
  } catch {
    return [];
  }
}

export function writeSampleBookings(bookings: SampleBooking[]) {
  localStorage.setItem(SAMPLE_BOOKINGS_KEY, JSON.stringify(bookings.slice(-100)));
}

export function sampleBookingTickets(bookings: SampleBooking[]) {
  return bookings.flatMap((booking) => booking.seats.map((seat) => ({
    booking_id: `sample-${booking.id}`,
    booking_status: "sample",
    currency: booking.currency,
    total_minor: booking.total_minor,
    created_at: booking.created_at,
    slug: booking.slug,
    title: booking.title,
    venue_name: booking.venue_name,
    city: booking.city,
    starts_at: booking.starts_at,
    ends_at: booking.ends_at,
    ticket_id: `sample-${booking.id}-${seat.id}`,
    ticket_status: "sample",
    valid_until: booking.ends_at ?? booking.starts_at,
    section_name: seat.section_name,
    row_label: seat.row_label,
    seat_number: seat.seat_number,
    qr_token: null,
    is_sample_local: true,
  })));
}
