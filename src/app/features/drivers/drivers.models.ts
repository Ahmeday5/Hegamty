import { AccountLocationFilter, AccountPlace, GeoPoint } from '../accounts/account-profile';

/**
 * Drivers (`/admin/drivers`). Accounts are created from the driver app; the
 * dashboard reviews them, can ban / lift a ban and delete — there's no edit.
 * `active` and `available` are owned by the backend.
 */

export interface DriverVehicle {
  model: string;
  /** As entered in the app — usually an English colour name ("grey"). */
  color: string;
  type: string;
  plate: string;
}

export interface Driver {
  id: string;
  fullName: string;
  phone: string;
  nationalIdNumber: string;
  vehicle: DriverVehicle;
  /** Absolute URL, or `null` when not uploaded. */
  photoUrl: string | null;
  active: boolean;
  /** Online and accepting trips right now. */
  available: boolean;
  banned: boolean;
  /** ISO timestamp, or `null` when the server sent none. */
  createdAt: string | null;
  /** Soft-deleted by an admin (the record is still readable). */
  deleted: boolean;
  deletedAt: string | null;
  /** Country and governorate the driver works in. */
  place: AccountPlace;
  /** Last known position. */
  position: GeoPoint | null;
  lastActiveAt: string | null;
  trips: DriverTripCounts;
  /** 0–5; `0` with no reviews. */
  rating: number;
  reviewsCount: number;
  documents: DriverDocuments;
  /** ISO date; `null` when not entered. */
  licenseExpiry: string | null;
  vehicleLicenseNumber: string;
}

export interface DriverTripCounts {
  total: number;
  completed: number;
  cancelled: number;
  rejected: number;
}

/** Absolute URLs, `null` when not uploaded. */
export interface DriverDocuments {
  vehicleImage: string | null;
  nationalIdFront: string | null;
  nationalIdBack: string | null;
  vehicleLicenseFront: string | null;
  vehicleLicenseBack: string | null;
}

// ─────────── list filters ───────────

/** Server-side filters; `null` = no constraint. The location is the driver's work area. */
export interface DriverFilter extends AccountLocationFilter {
  name: string | null;
  phone: string | null;
  active: boolean | null;
  banned: boolean | null;
  /** Include soft-deleted accounts (`IncludeDeleted`). */
  deletedOnly: boolean;
}

export const NO_DRIVER_FILTER: DriverFilter = { name: null, phone: null, active: null, banned: null, countryId: null, governorateId: null, deletedOnly: false };

export interface DriverCounts {
  all: number;
  active: number;
  inactive: number;
  banned: number;
  available: number;
  /** Drivers that haven't picked a country yet. */
  withoutCountry: number;
}

// ─────────── trips & reviews ───────────

/** Wire enum `TripStatus`. */
export type TripStatus = 'Assigned' | 'Accepted' | 'Rejected' | 'OnTheWay' | 'Arrived' | 'Completed' | 'Cancelled';

export const TRIP_STATUS_META: Record<TripStatus, { label: string; chip: string }> = {
  Assigned: { label: 'بانتظار السائق', chip: 'chip--amber' },
  Accepted: { label: 'مقبولة', chip: 'chip--blue' },
  Rejected: { label: 'مرفوضة', chip: 'chip--red' },
  OnTheWay: { label: 'في الطريق', chip: 'chip--teal' },
  Arrived: { label: 'وصل', chip: 'chip--teal' },
  Completed: { label: 'مكتملة', chip: 'chip--green' },
  Cancelled: { label: 'ملغاة', chip: 'chip--slate' },
};

/** One delivery of a technician to a booking. */
export interface DriverTrip {
  tripId: string;
  bookingId: string;
  bookingRef: string;
  status: TripStatus;
  specialistId: string;
  specialistName: string;
  clientName: string;
  pickup: string;
  destination: string;
  bookingDate: string | null;
  assignedAt: string | null;
  completedAt: string | null;
  distanceKm: number | null;
  /** The driver's fare (paid by the technician); `null` when not set. */
  fare: number | null;
  currency: string;
  countryName: string;
}

/** Totals per trip state (`/admin/drivers/{id}/bookings/stats`). */
export interface DriverTripStats {
  total: number;
  completed: number;
  cancelled: number;
  rejected: number;
  inProgress: number;
}

export interface DriverReview {
  id: string;
  bookingId: string;
  specialistId: string;
  specialistName: string;
  specialistPhotoUrl: string | null;
  rating: number;
  comment: string;
  createdAt: string | null;
  /** Hidden by the admin from the driver's public rating. */
  hidden: boolean;
}

export interface DriverReviewsPage {
  items: DriverReview[];
  count: number;
  totalPages: number;
  average: number;
  reviewsCount: number;
  /** Stars (1–5) → count. */
  distribution: Partial<Record<number, number>>;
}

// ─────────── display meta ───────────

export type DriverActivity = 'active' | 'inactive';
export const DRIVER_ACTIVITIES: readonly DriverActivity[] = ['active', 'inactive'];

export const DRIVER_ACTIVITY_META: Record<DriverActivity, { label: string; chip: string }> = {
  active: { label: 'نشط', chip: 'chip--green' },
  inactive: { label: 'غير نشط', chip: 'chip--slate' },
};

export const activityOf = (d: Pick<Driver, 'active'>): DriverActivity => (d.active ? 'active' : 'inactive');

export type DriverAvailability = 'available' | 'offline';

export const DRIVER_AVAILABILITY_META: Record<DriverAvailability, { label: string; chip: string }> = {
  available: { label: 'متاح للرحلات', chip: 'chip--blue' },
  offline: { label: 'غير متاح', chip: 'chip--slate' },
};

export const availabilityOf = (d: Pick<Driver, 'available'>): DriverAvailability => (d.available ? 'available' : 'offline');

/** Accounts registered in the last N days get a "جديد" badge. */
const NEW_DRIVER_DAYS = 10;

export function isNewDriver(d: Pick<Driver, 'createdAt'>, now = Date.now()): boolean {
  return !!d.createdAt && now - +new Date(d.createdAt) < NEW_DRIVER_DAYS * 86_400_000;
}

// ─────────── vehicle colour ───────────

const COLOR_NAMES_AR: Record<string, string> = {
  white: 'أبيض',
  black: 'أسود',
  grey: 'رمادي',
  gray: 'رمادي',
  silver: 'فضي',
  red: 'أحمر',
  blue: 'أزرق',
  navy: 'كحلي',
  green: 'أخضر',
  yellow: 'أصفر',
  orange: 'برتقالي',
  brown: 'بني',
  beige: 'بيج',
  gold: 'ذهبي',
  maroon: 'نبيتي',
};

/** "grey" → "رمادي"; anything unknown is shown as entered. */
export function vehicleColorLabel(color: string): string {
  return COLOR_NAMES_AR[color.trim().toLowerCase()] ?? color;
}

/** Swatch colour for a known name, else `null` (no swatch for free text). */
export function vehicleColorSwatch(color: string): string | null {
  const key = color.trim().toLowerCase();
  return key in COLOR_NAMES_AR ? key : null;
}

/** Wire `VehicleType` (`Car` on the driver DTO, `car` inside bookings) → Arabic. */
const VEHICLE_TYPE_AR: Record<string, string> = {
  car: 'سيارة',
  motorcycle: 'دراجة نارية',
  scooter: 'سكوتر',
  tuktuk: 'توك توك',
};

export function vehicleTypeLabel(type: string | null | undefined): string {
  const v = type?.trim() ?? '';
  return VEHICLE_TYPE_AR[v.toLowerCase()] ?? (v || '—');
}

/** "Toyota Corolla · أبيض" — one line for tables. */
export function vehicleSummary(v: DriverVehicle): string {
  return [v.model, v.color && vehicleColorLabel(v.color)].filter(Boolean).join(' · ') || '—';
}
