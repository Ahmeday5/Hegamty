import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { asPaged, fetchAllPages } from '../../core/utils/api-list.util';
import { resolveAssetUrl } from '../../core/utils/asset-url.util';
import { parseApiDate } from '../../core/utils/api-date.util';
import { Page, PageRequest, toPageMeta } from '../../core/models/page.model';
import { ANY_LOCATION, AccountLocationFilter, CountsScope } from '../accounts/account-profile';
import { deletedAwareCounts, deletedListParams } from '../accounts/deleted-accounts';
import { locationParams, toGeoPoint, toPlace } from '../accounts/account-wire';
import {
  Driver,
  DriverCounts,
  DriverFilter,
  DriverReview,
  DriverReviewsPage,
  DriverTrip,
  DriverTripStats,
  TRIP_STATUS_META,
  TripStatus,
} from './drivers.models';

// ─────────── wire format ───────────

interface DriverDto {
  id: number;
  fullName: string | null;
  phone: string | null;
  nationalIdNumber: string | null;
  vehicleModel: string | null;
  vehicleColor: string | null;
  vehicleType: string | null;
  vehicleImageUrl?: string | null;
  plateNumber: string | null;
  profileImageUrl: string | null;
  isActive: boolean;
  isAvailable: boolean;
  isBanned: boolean;
  createdAt: string | null;
  isDeleted?: boolean | null;
  deletedAt?: string | null;
  countryId?: number | null;
  countryName?: string | null;
  countryNameEn?: string | null;
  governorateId?: number | null;
  governorateName?: string | null;
  governorateNameAr?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  drivingLicenseExpiryDate?: string | null;
  vehicleLicenseNumber?: string | null;
  nationalIdFrontUrl?: string | null;
  nationalIdBackUrl?: string | null;
  vehicleLicenseFrontUrl?: string | null;
  vehicleLicenseBackUrl?: string | null;
  tripsCount?: number | null;
  completedTripsCount?: number | null;
  cancelledTripsCount?: number | null;
  rejectedTripsCount?: number | null;
  rating?: number | null;
  reviewsCount?: number | null;
  lastActiveAt?: string | null;
}

interface DriverSummaryDto {
  total: number | null;
  active: number | null;
  inactive: number | null;
  available: number | null;
  banned: number | null;
  withoutCountry: number | null;
}

interface DriverTripDto {
  tripId: number;
  bookingId: number;
  bookingRef: string | null;
  tripStatus: string | null;
  specialistId: number;
  specialistName: string | null;
  clientName: string | null;
  pickupAddress: string | null;
  destinationAddress: string | null;
  bookingDate: string | null;
  assignedAt: string | null;
  completedAt: string | null;
  distanceKm: number | null;
  fare: number | null;
  currency: string | null;
  countryName: string | null;
}

interface DriverTripStatsDto {
  total: number | null;
  completed: number | null;
  cancelled: number | null;
  rejected: number | null;
  accepted: number | null;
  inProgress: number | null;
  arrived: number | null;
}

interface DriverReviewDto {
  id: number;
  bookingId: number;
  specialistId: number;
  specialistName: string | null;
  specialistPhotoUrl: string | null;
  rating: number | null;
  comment: string | null;
  createdAt: string | null;
  isHidden: boolean;
}

const ENDPOINT = 'admin/drivers';

// ─────────── mapping ───────────

const text = (v: string | null | undefined) => v?.trim() ?? '';
const n0 = (v: number | null | undefined) => Math.max(0, Math.round(Number(v) || 0));

function optNum(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toDriver(dto: DriverDto): Driver {
  return {
    id: String(dto.id),
    fullName: text(dto.fullName) || '—',
    phone: text(dto.phone),
    nationalIdNumber: text(dto.nationalIdNumber),
    vehicle: {
      model: text(dto.vehicleModel),
      color: text(dto.vehicleColor),
      type: text(dto.vehicleType),
      plate: text(dto.plateNumber),
    },
    photoUrl: resolveAssetUrl(dto.profileImageUrl),
    active: !!dto.isActive,
    available: !!dto.isAvailable,
    banned: !!dto.isBanned,
    createdAt: parseApiDate(dto.createdAt),
    deleted: !!dto.isDeleted,
    deletedAt: parseApiDate(dto.deletedAt),
    place: {
      country: toPlace(dto.countryId, dto.countryName, dto.countryNameEn),
      governorate: toPlace(dto.governorateId, dto.governorateNameAr, dto.governorateName),
    },
    position: toGeoPoint(dto.latitude, dto.longitude),
    lastActiveAt: parseApiDate(dto.lastActiveAt),
    trips: {
      total: n0(dto.tripsCount),
      completed: n0(dto.completedTripsCount),
      cancelled: n0(dto.cancelledTripsCount),
      rejected: n0(dto.rejectedTripsCount),
    },
    rating: Math.min(5, Math.max(0, Number(dto.rating) || 0)),
    reviewsCount: n0(dto.reviewsCount),
    documents: {
      vehicleImage: resolveAssetUrl(dto.vehicleImageUrl),
      nationalIdFront: resolveAssetUrl(dto.nationalIdFrontUrl),
      nationalIdBack: resolveAssetUrl(dto.nationalIdBackUrl),
      vehicleLicenseFront: resolveAssetUrl(dto.vehicleLicenseFrontUrl),
      vehicleLicenseBack: resolveAssetUrl(dto.vehicleLicenseBackUrl),
    },
    licenseExpiry: parseApiDate(dto.drivingLicenseExpiryDate),
    vehicleLicenseNumber: text(dto.vehicleLicenseNumber),
  };
}

function tripStatus(raw: string | null | undefined): TripStatus {
  const v = raw?.trim().toLowerCase() ?? '';
  return (Object.keys(TRIP_STATUS_META) as TripStatus[]).find((s) => s.toLowerCase() === v) ?? 'Assigned';
}

function toTrip(dto: DriverTripDto): DriverTrip {
  return {
    tripId: String(dto.tripId),
    bookingId: String(dto.bookingId),
    bookingRef: text(dto.bookingRef),
    status: tripStatus(dto.tripStatus),
    specialistId: String(dto.specialistId),
    specialistName: text(dto.specialistName) || '—',
    clientName: text(dto.clientName) || '—',
    pickup: text(dto.pickupAddress),
    destination: text(dto.destinationAddress),
    bookingDate: parseApiDate(dto.bookingDate),
    assignedAt: parseApiDate(dto.assignedAt),
    completedAt: parseApiDate(dto.completedAt),
    distanceKm: optNum(dto.distanceKm),
    fare: optNum(dto.fare),
    currency: text(dto.currency),
    countryName: text(dto.countryName),
  };
}

function toReview(dto: DriverReviewDto): DriverReview {
  return {
    id: String(dto.id),
    bookingId: String(dto.bookingId),
    specialistId: String(dto.specialistId),
    specialistName: text(dto.specialistName) || '—',
    specialistPhotoUrl: resolveAssetUrl(dto.specialistPhotoUrl),
    rating: Math.min(5, Math.max(0, Math.round(Number(dto.rating) || 0))),
    comment: text(dto.comment),
    createdAt: parseApiDate(dto.createdAt),
    hidden: !!dto.isHidden,
  };
}

function toParams(f: DriverFilter, page: PageRequest): Record<string, unknown> {
  return {
    PageIndex: page.pageIndex,
    PageSize: page.pageSize,
    ...filterParams(f),
  };
}

function filterParams(f: DriverFilter): Record<string, unknown> {
  return {
    name: f.name,
    phone: f.phone,
    isActive: f.active,
    isBanned: f.banned,
    ...locationParams(f),
    ...deletedListParams(f.deletedOnly),
  };
}

/**
 * HTTP boundary for drivers. Reads are silent (the pages render their own
 * loading / error states); actions use inline handling too — the caller
 * owns spinner and message. Actions respond with `data: null`.
 */
@Injectable({ providedIn: 'root' })
export class DriversApi {
  private readonly api = inject(ApiService);

  list(filter: DriverFilter, page: PageRequest): Observable<Page<Driver>> {
    return this.getPage(filter, page).pipe(map((paged) => ({ items: paged.data.map(toDriver), page: toPageMeta(paged, page) })));
  }

  /** Every page for the filters, drained (exports). */
  listAll(filter: DriverFilter): Observable<Driver[]> {
    return fetchAllPages((pageIndex, pageSize) => this.getPage(filter, { pageIndex, pageSize })).pipe(map((list) => list.map(toDriver)));
  }

  /** Totals behind the KPIs and tabs within a work area (`/admin/drivers/summary`). */
  counts(scope: CountsScope = { ...ANY_LOCATION, deletedOnly: false }): Observable<DriverCounts> {
    return deletedAwareCounts(scope.deletedOnly, (extra) => this.summary({ ...locationParams(scope), ...extra }));
  }

  private summary(params: Record<string, unknown>): Observable<DriverCounts> {
    return this.api
      .get<DriverSummaryDto | null>(`${ENDPOINT}/summary`, { params, context: withInlineHandling() })
      .pipe(
        map((dto) => ({
          all: n0(dto?.total),
          active: n0(dto?.active),
          inactive: n0(dto?.inactive),
          banned: n0(dto?.banned),
          available: n0(dto?.available),
          withoutCountry: n0(dto?.withoutCountry),
        })),
      );
  }

  byId(id: string): Observable<Driver> {
    return this.api.get<DriverDto>(`${ENDPOINT}/${id}`, { context: withInlineHandling() }).pipe(map(toDriver));
  }

  trips(id: string, page: PageRequest): Observable<Page<DriverTrip>> {
    const params = { PageIndex: page.pageIndex, PageSize: page.pageSize };
    return this.api.get<unknown>(`${ENDPOINT}/${id}/bookings`, { params, context: withInlineHandling() }).pipe(
      map((res) => asPaged<DriverTripDto>(res)),
      map((paged) => ({ items: paged.data.map(toTrip), page: toPageMeta(paged, page) })),
    );
  }

  tripStats(id: string): Observable<DriverTripStats> {
    return this.api.get<DriverTripStatsDto | null>(`${ENDPOINT}/${id}/bookings/stats`, { context: withInlineHandling() }).pipe(
      map((dto) => ({
        total: n0(dto?.total),
        completed: n0(dto?.completed),
        cancelled: n0(dto?.cancelled),
        rejected: n0(dto?.rejected),
        inProgress: n0(dto?.accepted) + n0(dto?.inProgress) + n0(dto?.arrived),
      })),
    );
  }

  reviews(id: string, page: PageRequest): Observable<DriverReviewsPage> {
    const params = { PageIndex: page.pageIndex, PageSize: page.pageSize };
    return this.api.get<unknown>(`${ENDPOINT}/${id}/reviews`, { params, context: withInlineHandling() }).pipe(
      map((res) => {
        const paged = asPaged<DriverReviewDto>(res);
        const raw = (res ?? {}) as { average?: unknown; reviewsCount?: unknown; distribution?: Record<string, unknown> | null };
        const distribution: Partial<Record<number, number>> = {};
        for (const [k, v] of Object.entries(raw.distribution ?? {})) {
          const stars = Number(k);
          if (stars >= 1 && stars <= 5) distribution[stars] = n0(Number(v));
        }
        return {
          items: paged.data.map(toReview),
          count: paged.count,
          totalPages: Math.max(1, paged.totalPages),
          average: Math.min(5, Math.max(0, Number(raw.average) || 0)),
          reviewsCount: n0(Number(raw.reviewsCount) || paged.count),
          distribution,
        };
      }),
    );
  }

  /** Hides / shows a review in the driver's public rating. */
  setReviewHidden(reviewId: string, hidden: boolean): Observable<DriverReview> {
    return this.api
      .put<DriverReviewDto>(`${ENDPOINT}/reviews/${reviewId}/visibility`, { isHidden: hidden }, { context: withInlineHandling() })
      .pipe(map(toReview));
  }

  ban(id: string): Observable<Driver | null> {
    return this.act(id, 'ban');
  }

  unban(id: string): Observable<Driver | null> {
    return this.act(id, 'unban');
  }

  /** The backend answers with the updated record; `null` if it sent none. */
  private act(id: string, action: 'ban' | 'unban'): Observable<Driver | null> {
    return this.api
      .post<DriverDto | null>(`${ENDPOINT}/${id}/${action}`, null, { context: withInlineHandling() })
      .pipe(map((dto) => (dto && typeof dto === 'object' && 'id' in dto ? toDriver(dto) : null)));
  }

  private getPage(filter: DriverFilter, page: PageRequest) {
    return this.api
      .get<unknown>(ENDPOINT, { params: toParams(filter, page), context: withInlineHandling() })
      .pipe(map((res) => asPaged<DriverDto>(res)));
  }
}
