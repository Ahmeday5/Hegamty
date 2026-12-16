import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { parseApiDate } from '../../core/utils/api-date.util';
import { bookingStatusFromWire } from '../bookings/bookings.api';
import {
  BookingStatusBreakdown,
  BookingTrend,
  CountryPerformance,
  DailyCount,
  DashboardQuery,
  DashboardSnapshot,
  DashboardSummary,
  DriverStats,
  GovernorateBookings,
  RecentBooking,
  ServiceShare,
  TopSpecialist,
  TrendedCount,
} from './dashboard.models';

// ─────────── wire format ───────────

type Num = number | null | undefined;
type Str = string | null | undefined;

interface SummaryDto {
  todayConfirmedBookingsCount: Num;
  subscribedSpecialistsCount: Num;
  totalApprovedSpecialistsCount: Num;
  todayBookingsCount: Num;
  averageRating: Num;
  averageRatingTrendPercent: Num;
  registeredClientsCount: Num;
  registeredClientsTrendPercent: Num;
  bookings30DaysCount: Num;
  bookings30DaysTrendPercent: Num;
  subscriptions30DaysCount: Num;
  subscriptions30DaysTrendPercent: Num;
}

interface CountryPerformanceDto {
  countryId: number;
  countryName: Str;
  currency: Str;
  governorateCount: Num;
  bookingsCount: Num;
  servicesCount: Num;
  subscribersCount: Num;
  specialistsCount: Num;
  clientsCount: Num;
  driversCount?: Num;
  activeDriversNow?: Num;
  pendingSpecialistsCount?: Num;
  /** Behind `BACKEND_FEATURES.countryActiveCounts`. */
  activeServicesCount?: Num;
  activePackagesCount?: Num;
}

interface StatusBreakdownDto {
  total: Num;
  pending: Num;
  confirmed: Num;
  completed: Num;
  cancelled: Num;
}

interface DailyCountDto {
  date: Str;
  count: Num;
}

interface BookingTrendDto {
  total30Days: Num;
  trendPercent: Num;
  current: DailyCountDto[] | null;
  previous: DailyCountDto[] | null;
}

interface TopServiceDto {
  serviceName: Str;
  count: Num;
  percentage: Num;
}

interface TopSpecialistDto {
  specialistId: number;
  fullName: Str;
  countryName: Str;
  averageRating: Num;
  completedSessionsCount: Num;
}

interface GovernorateBookingsDto {
  governorateId: number;
  governorateName: Str;
  bookingsCount: Num;
}

interface DriverStatsDto {
  driverSessions30DaysCount: Num;
  activeDriversCount: Num;
}

interface RecentBookingDto {
  id: number;
  bookingRef: Str;
  countryName: Str;
  clientName: Str;
  clientGovernorateName: Str;
  serviceName: Str;
  specialistName: Str;
  bookingDate: Str;
  totalPrice: Num;
  currency: Str;
  status: Str;
}

interface DashboardDto {
  summary: SummaryDto | null;
  countryPerformance: CountryPerformanceDto[] | null;
  bookingStatusBreakdown: StatusBreakdownDto | null;
  bookingTrend: BookingTrendDto | null;
  topServices: TopServiceDto[] | null;
  topSpecialists: TopSpecialistDto[] | null;
  bookingsByGovernorate: GovernorateBookingsDto[] | null;
  driverStats: DriverStatsDto | null;
  recentBookings: RecentBookingDto[] | null;
}

const ENDPOINT = 'admin/dashboard';

// ─────────── mapping ───────────

/** Non-negative integer count. */
const count = (v: Num): number => Math.max(0, Math.round(Number(v) || 0));
/** Finite number, rounded to one decimal (percentages, ratings). */
const decimal = (v: Num): number => Math.round((Number(v) || 0) * 10) / 10;
const text = (v: Str, fallback = '—'): string => v?.trim() || fallback;
const list = <T>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);

const trended = (value: number, trend: Num): TrendedCount => ({ value, trend: decimal(trend) });

function toSummary(dto: SummaryDto | null): DashboardSummary {
  const s = dto ?? ({} as Partial<SummaryDto>);
  return {
    todayBookings: count(s.todayBookingsCount),
    todayConfirmedBookings: count(s.todayConfirmedBookingsCount),
    subscribedSpecialists: count(s.subscribedSpecialistsCount),
    approvedSpecialists: count(s.totalApprovedSpecialistsCount),
    averageRating: trended(Math.min(5, Math.max(0, decimal(s.averageRating))), s.averageRatingTrendPercent),
    registeredClients: trended(count(s.registeredClientsCount), s.registeredClientsTrendPercent),
    bookings30Days: trended(count(s.bookings30DaysCount), s.bookings30DaysTrendPercent),
    subscriptions30Days: trended(count(s.subscriptions30DaysCount), s.subscriptions30DaysTrendPercent),
  };
}

function toCountry(dto: CountryPerformanceDto): CountryPerformance {
  return {
    countryId: String(dto.countryId),
    countryName: text(dto.countryName),
    currency: text(dto.currency, ''),
    governorates: count(dto.governorateCount),
    bookings: count(dto.bookingsCount),
    services: count(dto.servicesCount),
    subscribers: count(dto.subscribersCount),
    specialists: count(dto.specialistsCount),
    clients: count(dto.clientsCount),
    drivers: count(dto.driversCount),
    activeDriversNow: count(dto.activeDriversNow),
    pendingSpecialists: count(dto.pendingSpecialistsCount),
    activeServices: dto.activeServicesCount === null || dto.activeServicesCount === undefined ? null : count(dto.activeServicesCount),
    activePackages: dto.activePackagesCount === null || dto.activePackagesCount === undefined ? null : count(dto.activePackagesCount),
  };
}

function toBreakdown(dto: StatusBreakdownDto | null): BookingStatusBreakdown {
  const byStatus = {
    pending: count(dto?.pending),
    confirmed: count(dto?.confirmed),
    completed: count(dto?.completed),
    cancelled: count(dto?.cancelled),
  };
  // `total` is authoritative; fall back to the sum if the server leaves it out.
  const sum = byStatus.pending + byStatus.confirmed + byStatus.completed + byStatus.cancelled;
  return { total: dto?.total == null ? sum : count(dto.total), ...byStatus };
}

function toDaily(rows: DailyCountDto[] | null): DailyCount[] {
  return list(rows)
    .map((r) => ({ date: parseApiDate(r.date), count: count(r.count) }))
    .filter((r): r is DailyCount => r.date !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function toTrend(dto: BookingTrendDto | null): BookingTrend {
  const current = toDaily(dto?.current ?? null);
  return {
    total: dto?.total30Days == null ? current.reduce((a, d) => a + d.count, 0) : count(dto.total30Days),
    trend: decimal(dto?.trendPercent),
    current,
    previous: toDaily(dto?.previous ?? null),
  };
}

function toService(dto: TopServiceDto): ServiceShare {
  return {
    name: text(dto.serviceName),
    count: count(dto.count),
    percentage: Math.min(100, Math.max(0, decimal(dto.percentage))),
  };
}

function toSpecialist(dto: TopSpecialistDto): TopSpecialist {
  return {
    id: String(dto.specialistId),
    name: text(dto.fullName),
    countryName: text(dto.countryName, ''),
    rating: Math.min(5, Math.max(0, decimal(dto.averageRating))),
    completedSessions: count(dto.completedSessionsCount),
  };
}

function toGovernorate(dto: GovernorateBookingsDto): GovernorateBookings {
  return {
    governorateId: String(dto.governorateId),
    governorateName: text(dto.governorateName),
    bookings: count(dto.bookingsCount),
  };
}

function toDrivers(dto: DriverStatsDto | null): DriverStats {
  return {
    sessions30Days: count(dto?.driverSessions30DaysCount),
    activeDrivers: count(dto?.activeDriversCount),
  };
}

function toRecent(dto: RecentBookingDto): RecentBooking {
  return {
    id: String(dto.id),
    ref: text(dto.bookingRef, `#${dto.id}`),
    countryName: text(dto.countryName, ''),
    clientName: text(dto.clientName),
    clientGovernorateName: text(dto.clientGovernorateName, ''),
    serviceName: text(dto.serviceName),
    specialistName: text(dto.specialistName),
    date: parseApiDate(dto.bookingDate),
    totalPrice: Math.max(0, Number(dto.totalPrice) || 0),
    currency: text(dto.currency, ''),
    status: bookingStatusFromWire(dto.status),
  };
}

function toSnapshot(dto: DashboardDto | null): DashboardSnapshot {
  return {
    summary: toSummary(dto?.summary ?? null),
    countries: list(dto?.countryPerformance).map(toCountry),
    bookingStatus: toBreakdown(dto?.bookingStatusBreakdown ?? null),
    bookingTrend: toTrend(dto?.bookingTrend ?? null),
    topServices: list(dto?.topServices).map(toService),
    topSpecialists: list(dto?.topSpecialists).map(toSpecialist),
    bookingsByGovernorate: list(dto?.bookingsByGovernorate).map(toGovernorate),
    drivers: toDrivers(dto?.driverStats ?? null),
    recentBookings: list(dto?.recentBookings).map(toRecent),
  };
}

/**
 * HTTP boundary for the overview. Silent (inline handling) — the page
 * renders its own loading and error states. Every section is mapped
 * defensively, so a partial payload still renders.
 */
@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private readonly api = inject(ApiService);

  snapshot(query: DashboardQuery): Observable<DashboardSnapshot> {
    return this.api
      .get<DashboardDto | null>(ENDPOINT, {
        params: { countryId: query.countryId, referenceDate: query.referenceDate },
        context: withInlineHandling(),
      })
      .pipe(map(toSnapshot));
  }
}
