import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { ApiError } from '../../core/models/api-response.model';
import { resolveAssetUrl } from '../../core/utils/asset-url.util';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { asPaged, fetchAllPages } from '../../core/utils/api-list.util';
import { parseApiDate } from '../../core/utils/api-date.util';
import { Page, PageRequest, toPageMeta } from '../../core/models/page.model';
import { PartiesDto, toParties } from '../accounts/account-wire';
import { PlaceResolver } from '../accounts/place-resolver.service';
import { ClientAddressDto, toAddress } from '../clients/clients.api';
import { Booking, BookingDriver, BookingItem, BookingQuery, BookingStats, BookingStatus, ServiceLocation, bookingDuration } from './bookings.models';

// ─────────── wire format ───────────

interface BookingItemDto {
  serviceId: number;
  name: string | null;
  /** `null` = open-ended service. */
  durationMinutes: number | null;
  price: number | null;
}

interface BookingDto extends PartiesDto {
  id: number;
  /** `null` for sessions at the technician's place. */
  addressId: number | null;
  /** Only on some endpoints (booking details); `null` for sessions at the technician's place. */
  address?: ClientAddressDto | null;
  /** `AtClient` | `AtSpecialist`. */
  serviceLocation?: string | null;
  servicePrice?: number | null;
  transportFee?: number | null;
  distanceKm?: number | null;
  /** Driver's fare — not included in `totalPrice`. */
  driverDeliveryFee?: number | null;
  bookingDate: string | null;
  endsAt?: string | null;
  timeZone?: string | null;
  hasDriver?: boolean;
  driver?: BookingDriverDto | null;
  cancelledBy?: string | null;
  cancellationReason?: string | null;
  status: string | null;
  totalPrice: number | null;
  paymentMethod: string | null;
  notes: string | null;
  items: BookingItemDto[] | null;
}

interface BookingDriverDto {
  id: number;
  name: string | null;
  phone: string | null;
  photoUrl: string | null;
  vehicleModel: string | null;
  vehicleColor: string | null;
  plateNumber: string | null;
  tripStatus: string | null;
  distanceKm: number | null;
  fare: number | null;
}

interface BookingStatsDto {
  total: number | null;
  pending: number | null;
  confirmed: number | null;
  completed: number | null;
  cancelled: number | null;
}

/** Whose bookings — the path segment of `/admin/{owner}/{id}/bookings`. */
export type BookingOwner = 'clients' | 'specialists';

const ENDPOINT = 'admin/bookings';

const STATUS_FROM_WIRE: Record<string, BookingStatus> = {
  pending: 'pending',
  confirmed: 'confirmed',
  completed: 'completed',
  cancelled: 'cancelled',
  canceled: 'cancelled',
};

/** Case-insensitive; unknown values read as `pending`. Shared with other endpoints that embed bookings. */
export function bookingStatusFromWire(raw: string | null | undefined): BookingStatus {
  return STATUS_FROM_WIRE[raw?.trim().toLowerCase() ?? ''] ?? 'pending';
}

const LOCATION_FROM_WIRE: Record<string, ServiceLocation> = {
  atclient: 'atClient',
  atspecialist: 'atSpecialist',
};

/** Case-insensitive; unknown / missing values read as `null`. */
export function serviceLocationFromWire(raw: string | null | undefined): ServiceLocation | null {
  return LOCATION_FROM_WIRE[raw?.trim().toLowerCase() ?? ''] ?? null;
}

/** A finite number, or `null` for null / undefined / garbage. */
function optNum(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ─────────── mapping ───────────

function toItem(dto: BookingItemDto): BookingItem {
  const minutes = Number(dto.durationMinutes) || 0;
  return {
    serviceId: String(dto.serviceId),
    name: dto.name?.trim() || '—',
    price: Number(dto.price) || 0,
    durationMin: minutes > 0 ? minutes : null,
  };
}

function toStats(dto: BookingStatsDto | null): BookingStats {
  const n = (v: number | null | undefined) => Math.max(0, Math.round(Number(v) || 0));
  const stats = {
    pending: n(dto?.pending),
    confirmed: n(dto?.confirmed),
    completed: n(dto?.completed),
    cancelled: n(dto?.cancelled),
  };
  // `total` is authoritative; fall back to the sum if the server leaves it out.
  const sum = stats.pending + stats.confirmed + stats.completed + stats.cancelled;
  return { all: dto?.total == null ? sum : n(dto.total), ...stats };
}

function toParams(q: BookingQuery, page: PageRequest): Record<string, unknown> {
  return {
    PageIndex: page.pageIndex,
    PageSize: page.pageSize,
    clientId: q.clientId,
    specialistId: q.specialistId,
    clientCountryId: q.clientLocation.countryId,
    clientGovernorateId: q.clientLocation.countryId ? q.clientLocation.governorateId : null,
    specialistCountryId: q.specialistLocation.countryId,
    specialistGovernorateId: q.specialistLocation.countryId ? q.specialistLocation.governorateId : null,
  };
}

/**
 * HTTP boundary for bookings (read-only — bookings originate in the app).
 * Reads are silent: the calling page renders its own loading / error states.
 */
@Injectable({ providedIn: 'root' })
export class BookingsApi {
  private readonly api = inject(ApiService);
  private readonly places = inject(PlaceResolver);

  list(query: BookingQuery, page: PageRequest): Observable<Page<Booking>> {
    return this.getPage(ENDPOINT, toParams(query, page)).pipe(
      map((paged) => ({ items: paged.data.map((d) => this.toBooking(d)), page: toPageMeta(paged, page) })),
    );
  }

  /** Every page for the filters, drained (status filtering, totals, exports). */
  listAll(query: BookingQuery): Observable<Booking[]> {
    return this.drain(ENDPOINT, (page) => toParams(query, page));
  }

  /**
   * One booking by id (`/admin/bookings/{id}` — the details shape, which also
   * embeds the address). Emits `null` when it doesn't exist (404).
   */
  find(id: string): Observable<Booking | null> {
    return this.api.get<BookingDto>(`${ENDPOINT}/${id}`, { context: withInlineHandling() }).pipe(
      map((dto) => (dto ? this.toBooking(dto) : null)),
      catchError((err: ApiError) => (err?.status === 404 ? of(null) : throwError(() => err))),
    );
  }

  /**
   * Admin cancellation (`PUT /admin/bookings/{id}/cancel`) — only while pending
   * or confirmed (409 otherwise). Answers with the updated booking.
   */
  cancel(id: string, reason: string): Observable<Booking> {
    return this.api
      .put<BookingDto>(`${ENDPOINT}/${id}/cancel`, { reason: reason.trim() || null }, { context: withInlineHandling() })
      .pipe(map((dto) => this.toBooking(dto)));
  }

  /** All bookings of one technician. */
  ofSpecialist(id: string): Observable<Booking[]> {
    return this.ofOwner('specialists', id);
  }

  /** All bookings of one customer. */
  ofClient(id: string): Observable<Booking[]> {
    return this.ofOwner('clients', id);
  }

  /** Totals per status for one account, counted by the server. */
  statsOf(owner: BookingOwner, id: string): Observable<BookingStats> {
    return this.api
      .get<BookingStatsDto | null>(`admin/${owner}/${id}/bookings/stats`, { context: withInlineHandling() })
      .pipe(map(toStats));
  }

  private ofOwner(owner: BookingOwner, id: string): Observable<Booking[]> {
    return this.drain(`admin/${owner}/${id}/bookings`, (page) => ({ PageIndex: page.pageIndex, PageSize: page.pageSize }));
  }

  private getPage(url: string, params: Record<string, unknown>) {
    return this.api.get<unknown>(url, { params, context: withInlineHandling() }).pipe(map((res) => asPaged<BookingDto>(res)));
  }

  private drain(url: string, params: (page: PageRequest) => Record<string, unknown>): Observable<Booking[]> {
    return fetchAllPages((pageIndex, pageSize) => this.getPage(url, params({ pageIndex, pageSize }))).pipe(
      map((list) => list.map((d) => this.toBooking(d))),
    );
  }

  private toDriver(d: BookingDriverDto): BookingDriver {
    return {
      id: String(d.id),
      name: d.name?.trim() || '—',
      phone: d.phone?.trim() ?? '',
      photoUrl: resolveAssetUrl(d.photoUrl),
      vehicle: [d.vehicleModel?.trim(), d.vehicleColor?.trim()].filter(Boolean).join(' · '),
      plate: d.plateNumber?.trim() ?? '',
      tripStatus: d.tripStatus?.trim() ?? '',
      distanceKm: optNum(d.distanceKm),
      fare: optNum(d.fare),
    };
  }

  private toBooking(dto: BookingDto): Booking {
    const method = dto.paymentMethod?.trim() ?? '';
    const items = (dto.items ?? []).map(toItem);
    const itemsSum = items.reduce((sum, i) => sum + i.price, 0);
    const servicePrice = optNum(dto.servicePrice) ?? itemsSum;
    const transportFee = Math.max(0, optNum(dto.transportFee) ?? 0);
    const total = optNum(dto.totalPrice);
    const atSpecialist = serviceLocationFromWire(dto.serviceLocation) === 'atSpecialist';
    return {
      id: String(dto.id),
      ...toParties(dto, this.places),
      serviceLocation: serviceLocationFromWire(dto.serviceLocation),
      // Sessions at the technician's place have no client address (both fields come back null).
      addressId: !atSpecialist && dto.addressId && dto.addressId > 0 ? String(dto.addressId) : null,
      address: !atSpecialist && dto.address ? toAddress(dto.address) : null,
      date: parseApiDate(dto.bookingDate),
      endsAt: parseApiDate(dto.endsAt),
      timeZone: dto.timeZone?.trim() || null,
      driver: dto.driver && dto.driver.id > 0 ? this.toDriver(dto.driver) : null,
      cancelledBy: dto.cancelledBy?.trim() ?? '',
      cancellationReason: dto.cancellationReason?.trim() ?? '',
      status: bookingStatusFromWire(dto.status),
      items,
      duration: bookingDuration(items),
      servicePrice,
      transportFee,
      distanceKm: optNum(dto.distanceKm),
      // The driver's fare is never added to the total.
      totalPrice: total ?? servicePrice + transportFee,
      driverFee: optNum(dto.driverDeliveryFee),
      paymentMethod: method.toLowerCase() === 'cash' ? 'cash' : 'other',
      paymentLabel: method,
      notes: dto.notes?.trim() ?? '',
    };
  }
}
