import { BookingStatus } from '../bookings/bookings.models';

/**
 * Operations overview served in one call by `GET /admin/dashboard`. Every
 * figure is computed by the server for the requested country (or all of
 * them) as of the reference day; "30 days" windows end on that day.
 */

/** Server-side filters; `null` = server default (all countries / today). */
export interface DashboardQuery {
  countryId: string | null;
  /** Local calendar day, `yyyy-MM-dd`. */
  referenceDate: string | null;
}

/**
 * A count over the last 30 days with its change against the 30 before
 * (percent; the server reports 100 when the previous window was empty).
 */
export interface TrendedCount {
  value: number;
  trend: number;
}

export interface DashboardSummary {
  todayBookings: number;
  todayConfirmedBookings: number;
  /** Approved technicians with a running package subscription. */
  subscribedSpecialists: number;
  approvedSpecialists: number;
  /** 0–5. */
  averageRating: TrendedCount;
  registeredClients: TrendedCount;
  bookings30Days: TrendedCount;
  subscriptions30Days: TrendedCount;
}

export interface CountryPerformance {
  countryId: string;
  countryName: string;
  currency: string;
  governorates: number;
  bookings: number;
  services: number;
  subscribers: number;
  specialists: number;
  clients: number;
  drivers: number;
  activeDriversNow: number;
  pendingSpecialists: number;
  /** `null` until the backend serves it (`BACKEND_FEATURES.countryActiveCounts`). */
  activeServices: number | null;
  activePackages: number | null;
}

export type BookingStatusBreakdown = Record<BookingStatus | 'total', number>;

export interface DailyCount {
  /** ISO timestamp of the day's UTC midnight. */
  date: string;
  count: number;
}

/** Daily bookings for the 30 days up to the reference day, and the 30 before. */
export interface BookingTrend {
  total: number;
  trend: number;
  current: DailyCount[];
  previous: DailyCount[];
}

export interface ServiceShare {
  name: string;
  count: number;
  /** 0–100, of all booked services. */
  percentage: number;
}

export interface TopSpecialist {
  id: string;
  name: string;
  countryName: string;
  rating: number;
  completedSessions: number;
}

export interface GovernorateBookings {
  governorateId: string;
  /** As served (may be English) — prefer the catalog's Arabic name when known. */
  governorateName: string;
  bookings: number;
}

export interface DriverStats {
  sessions30Days: number;
  activeDrivers: number;
}

export interface RecentBooking {
  id: string;
  ref: string;
  countryName: string;
  clientName: string;
  clientGovernorateName: string;
  serviceName: string;
  specialistName: string;
  /** ISO; `null` when not set. */
  date: string | null;
  totalPrice: number;
  currency: string;
  status: BookingStatus;
}

export interface DashboardSnapshot {
  summary: DashboardSummary;
  countries: CountryPerformance[];
  bookingStatus: BookingStatusBreakdown;
  bookingTrend: BookingTrend;
  topServices: ServiceShare[];
  topSpecialists: TopSpecialist[];
  bookingsByGovernorate: GovernorateBookings[];
  drivers: DriverStats;
  recentBookings: RecentBooking[];
}
