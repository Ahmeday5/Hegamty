import { formatSpan } from '../../shared/utils/format.util';
import { AccountLocationFilter, AccountRef } from '../accounts/account-profile';
import { ClientAddress } from '../clients/clients.models';
import { IconName } from '../../shared/components/icon/icon.component';
import { OPEN_DURATION_LABEL } from '../services/service-catalog.models';

/**
 * Bookings are placed in the app and take place either at the customer's
 * home (one of their saved addresses) or at the technician's place. The
 * dashboard monitors them; the admin can cancel a pending or confirmed one
 * (with a reason). The price is paid to the technician directly, outside the platform.
 */

/** Where the session happens — wire values `AtClient` / `AtSpecialist`. */
export type ServiceLocation = 'atClient' | 'atSpecialist';

export const SERVICE_LOCATION_META: Record<ServiceLocation, { label: string; icon: IconName; chip: string }> = {
  atClient: { label: 'عند العميل', icon: 'home', chip: 'chip--teal' },
  atSpecialist: { label: 'عند الأخصائي', icon: 'map-pin', chip: 'chip--purple' },
};

/** Lifecycle: pending → confirmed → completed, or cancelled along the way. */
export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';

export const BOOKING_STATUSES: readonly BookingStatus[] = ['pending', 'confirmed', 'completed', 'cancelled'];

export const BOOKING_STATUS_META: Record<BookingStatus, { label: string; plural: string; chip: string; color: string }> = {
  pending: { label: 'بانتظار التأكيد', plural: 'بانتظار التأكيد', chip: 'chip--amber', color: 'var(--am)' },
  confirmed: { label: 'مؤكد', plural: 'مؤكدة', chip: 'chip--blue', color: 'var(--sk)' },
  completed: { label: 'مكتمل', plural: 'مكتملة', chip: 'chip--green', color: 'var(--gr)' },
  cancelled: { label: 'ملغي', plural: 'ملغاة', chip: 'chip--red', color: 'var(--re)' },
};

/** Totals per status — served by `/{clients|specialists}/{id}/bookings/stats`, or counted from a list. */
export type BookingStats = Record<BookingStatus | 'all', number>;

/** A catalog service in the booking, at the price and length agreed for it. */
export interface BookingItem {
  serviceId: string;
  name: string;
  price: number;
  /** Session length in minutes; `null` = open-ended (no fixed duration). */
  durationMin: number | null;
}

export type PaymentMethod = 'cash' | 'other';

export interface Booking {
  id: string;
  client: AccountRef;
  specialist: AccountRef;
  /** `null` when the backend didn't say — treat as unknown, not as either place. */
  serviceLocation: ServiceLocation | null;
  /**
   * One of the client's saved addresses (`/admin/clients/{id}/addresses`).
   * Always `null` for sessions at the technician's place.
   */
  addressId: string | null;
  /** The address embedded in the response, when the endpoint sends it (`null` otherwise). */
  address: ClientAddress | null;
  /** ISO date-time the session starts. */
  date: string | null;
  /** When it ends (`null` for open-ended sessions). */
  endsAt: string | null;
  /** IANA zone of the booking's country, e.g. "Africa/Cairo" — times are shown in it. */
  timeZone: string | null;
  /** The driver taking the technician, when one was assigned. */
  driver: BookingDriver | null;
  cancelledBy: string;
  cancellationReason: string;
  status: BookingStatus;
  items: BookingItem[];
  /** Derived from `items`. */
  duration: BookingDuration;
  /** Price of the services alone (`servicePrice`), in the booking's currency. */
  servicePrice: number;
  /**
   * Transport fee, fixed when the booking was created from the country's
   * price per km at that time — later price changes don't touch it.
   */
  transportFee: number;
  /** Distance the transport fee was priced on; `null` when not served. */
  distanceKm: number | null;
  /** services + transport. In the client's country's currency. */
  totalPrice: number;
  /** The driver's fare. Shown on its own — it is NOT part of `totalPrice`. `null` = no driver fare. */
  driverFee: number | null;
  paymentMethod: PaymentMethod;
  /** As sent, for methods the dashboard doesn't know yet. */
  paymentLabel: string;
  notes: string;
}

export interface BookingDriver {
  id: string;
  name: string;
  phone: string;
  photoUrl: string | null;
  vehicle: string;
  plate: string;
  /** Wire `TripStatus` (Assigned, Accepted, OnTheWay, Arrived, Completed …). */
  tripStatus: string;
  distanceKm: number | null;
  fare: number | null;
}

/** Wire `TripStatus` → label. */
export const TRIP_STATUS_LABELS: Record<string, string> = {
  assigned: 'بانتظار قبول السائق',
  accepted: 'قبل السائق الرحلة',
  rejected: 'رفض السائق الرحلة',
  ontheway: 'السائق في الطريق',
  arrived: 'وصل السائق',
  completed: 'اكتملت الرحلة',
  cancelled: 'أُلغيت الرحلة',
};

export const CANCELLED_BY_LABELS: Record<string, string> = {
  client: 'العميل',
  specialist: 'الفني',
  admin: 'الإدارة',
  system: 'النظام',
  driver: 'السائق',
};

/** "9:30 م" in the booking's own time zone (falls back to the browser's). */
export function formatBookingTime(iso: string | null, timeZone: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', timeZone: timeZone || undefined }).format(d);
  } catch {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }).format(d);
  }
}

export const PAYMENT_META: Record<PaymentMethod, { label: string }> = {
  cash: { label: 'نقدًا' },
  other: { label: 'أخرى' },
};

/** Server-side filters of `/admin/bookings`; `null` = no constraint. */
export interface BookingQuery {
  clientId: string | null;
  specialistId: string | null;
  /** The client's residence (sessions happen at the client's home). */
  clientLocation: AccountLocationFilter;
  /** The technician's work area. */
  specialistLocation: AccountLocationFilter;
}

/** List filters: the server query plus the status, applied in the browser (the API has no status filter). */
export interface BookingFilter extends BookingQuery {
  status: BookingStatus | null;
}

export type BookingCounts = BookingStats & {
  /** Sum of non-cancelled bookings — only meaningful within one country (one currency). */
  value: number;
};

export function countBookings(rows: readonly Booking[]): BookingCounts {
  const counts: BookingCounts = { all: rows.length, pending: 0, confirmed: 0, completed: 0, cancelled: 0, value: 0 };
  for (const b of rows) {
    counts[b.status]++;
    if (b.status !== 'cancelled') counts.value += b.totalPrice;
  }
  return counts;
}

/**
 * How long a booking runs: the timed items summed, and how many items have
 * no fixed length — those make the real end time unknown.
 */
export interface BookingDuration {
  minutes: number;
  openItems: number;
}

export function bookingDuration(items: readonly BookingItem[]): BookingDuration {
  let minutes = 0;
  let openItems = 0;
  for (const i of items) {
    if (i.durationMin === null) openItems++;
    else minutes += i.durationMin;
  }
  return { minutes, openItems };
}

/** "ساعة واحدة و30 دقيقة" · "45 دقيقة + مدة مفتوحة" · "مدة مفتوحة" · "—" (no items). */
export function formatBookingDuration(d: BookingDuration): string {
  if (!d.minutes) return d.openItems ? OPEN_DURATION_LABEL : '—';
  return d.openItems ? `${formatSpan(d.minutes)} + ${OPEN_DURATION_LABEL}` : formatSpan(d.minutes);
}

/** "حجامة رطبة" · "حجامة رطبة +2". */
export function itemsSummary(b: Pick<Booking, 'items'>): string {
  const [first, ...rest] = b.items;
  if (!first) return '—';
  return rest.length ? `${first.name} +${rest.length}` : first.name;
}
