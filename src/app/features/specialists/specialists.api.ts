import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { asList, asPaged, fetchAllPages } from '../../core/utils/api-list.util';
import { resolveAssetUrl } from '../../core/utils/asset-url.util';
import { parseApiDate } from '../../core/utils/api-date.util';
import { Page, PageRequest, toPageMeta } from '../../core/models/page.model';
import { ANY_LOCATION, AccountLocationFilter, CountsScope } from '../accounts/account-profile';
import { deletedAwareCounts, deletedListParams } from '../accounts/deleted-accounts';
import { locationParams, toGender, toGeoPoint, toPlace } from '../accounts/account-wire';
import {
  NO_SPECIALIST_FILTER,
  SPECIALIST_STATUSES,
  Specialist,
  SpecialistCounts,
  SpecialistFilter,
  SpecialistRating,
  SpecialistService,
  SpecialistStatus,
} from './specialists.models';

// ─────────── wire format ───────────

type StatusDto = 'Pending' | 'Approved' | 'Rejected';

interface SpecialistDto {
  id: number;
  fullName: string | null;
  phone: string | null;
  gender: string | null;
  age: number | null;
  birthDate: string | null;
  yearsOfExperience: number | null;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  status: StatusDto;
  isAvailable: boolean;
  isBanned: boolean;
  /** Served by the list; may be absent elsewhere. */
  averageRating?: number | null;
  reviewsCount?: number | null;
  /** English. */
  governorateName: string | null;
  governorateNameAr: string | null;
  governorateId: number | null;
  /** Arabic. */
  workingCountryName: string | null;
  workingCountryNameEn: string | null;
  workingCountryId: number | null;
  /** Arabic. */
  nationalityCountryName: string | null;
  nationalityCountryNameEn: string | null;
  nationalityCountryId: number | null;
  nationalIdFrontUrl: string | null;
  nationalIdBackUrl: string | null;
  nationalIdWithPersonUrl: string | null;
  profileImageUrl: string | null;
  createdAt: string | null;
  isDeleted?: boolean | null;
  deletedAt?: string | null;
  updatedAt: string | null;
}

interface SpecialistServiceDto {
  id: number;
  serviceCatalogPricingId: number;
  name: string | null;
  sectionName: string | null;
  countryName: string | null;
  currency: string | null;
  price: number;
  priceMin: number;
  priceMax: number;
  durationMinutes: number | null;
  description: string | null;
}

/** Review decisions, bans and lifts share one `POST /{id}/{action}` shape. */
type SpecialistAction = 'approve' | 'reject' | 'ban' | 'unban';

const ENDPOINT = 'admin/specialists';

const STATUS_TO_WIRE: Record<SpecialistStatus, StatusDto> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};
const STATUS_FROM_WIRE: Record<StatusDto, SpecialistStatus> = {
  Pending: 'pending',
  Approved: 'approved',
  Rejected: 'rejected',
};

// ─────────── mapping ───────────

function toRating(average: number | null | undefined, count: number | null | undefined): SpecialistRating | null {
  if (average == null && count == null) return null;
  const reviews = Math.max(0, Math.round(Number(count) || 0));
  const avg = Math.min(5, Math.max(0, Number(average) || 0));
  return { count: reviews, average: reviews ? Math.round(avg * 10) / 10 : 0 };
}

function toSpecialist(dto: SpecialistDto): Specialist {
  return {
    id: String(dto.id),
    fullName: dto.fullName?.trim() || '—',
    phone: dto.phone?.trim() ?? '',
    gender: toGender(dto.gender),
    age: dto.age && dto.age > 0 ? dto.age : null,
    birthDate: parseApiDate(dto.birthDate),
    experienceYears: Math.max(0, Number(dto.yearsOfExperience) || 0),
    description: dto.description?.trim() ?? '',
    status: STATUS_FROM_WIRE[dto.status] ?? 'pending',
    banned: !!dto.isBanned,
    available: !!dto.isAvailable,
    rating: toRating(dto.averageRating, dto.reviewsCount),
    workPlace: {
      country: toPlace(dto.workingCountryId, dto.workingCountryName, dto.workingCountryNameEn),
      governorate: toPlace(dto.governorateId, dto.governorateNameAr, dto.governorateName),
    },
    nationality: toPlace(dto.nationalityCountryId, dto.nationalityCountryName, dto.nationalityCountryNameEn),
    position: toGeoPoint(dto.latitude, dto.longitude),
    photoUrl: resolveAssetUrl(dto.profileImageUrl),
    documents: {
      idFront: resolveAssetUrl(dto.nationalIdFrontUrl),
      idBack: resolveAssetUrl(dto.nationalIdBackUrl),
      idWithPerson: resolveAssetUrl(dto.nationalIdWithPersonUrl),
    },
    createdAt: parseApiDate(dto.createdAt),
    deleted: !!dto.isDeleted,
    deletedAt: parseApiDate(dto.deletedAt),
    updatedAt: parseApiDate(dto.updatedAt),
  };
}

function toService(dto: SpecialistServiceDto): SpecialistService {
  const minutes = Number(dto.durationMinutes) || 0;
  return {
    id: String(dto.id),
    pricingId: String(dto.serviceCatalogPricingId),
    name: dto.name?.trim() ?? '',
    sectionName: dto.sectionName?.trim() ?? '',
    countryName: dto.countryName?.trim() ?? '',
    currency: dto.currency?.trim() ?? '',
    price: Number(dto.price) || 0,
    priceMin: Number(dto.priceMin) || 0,
    priceMax: Number(dto.priceMax) || 0,
    durationMin: minutes > 0 ? minutes : null,
    description: dto.description?.trim() ?? '',
  };
}

function toParams(filter: SpecialistFilter, page: PageRequest): Record<string, unknown> {
  return {
    PageIndex: page.pageIndex,
    PageSize: page.pageSize,
    name: filter.name,
    phone: filter.phone,
    status: filter.status ? STATUS_TO_WIRE[filter.status] : null,
    isBanned: filter.banned,
    ...locationParams(filter),
    ...deletedListParams(filter.deletedOnly),
  };
}

/**
 * HTTP boundary for technicians. Reads are silent (the pages render their
 * own loading/error states); actions use inline handling — the caller owns
 * spinner and message. Actions respond with `data: null`, so callers apply
 * the known outcome locally.
 */
@Injectable({ providedIn: 'root' })
export class SpecialistsApi {
  private readonly api = inject(ApiService);

  list(filter: SpecialistFilter, page: PageRequest): Observable<Page<Specialist>> {
    return this.api.get<unknown>(ENDPOINT, { params: toParams(filter, page), context: withInlineHandling() }).pipe(
      map((res) => {
        const paged = asPaged<SpecialistDto>(res);
        return { items: paged.data.map(toSpecialist), page: toPageMeta(paged, page) };
      }),
    );
  }

  /** Every page for the filters, drained (exports). */
  listAll(filter: SpecialistFilter): Observable<Specialist[]> {
    return fetchAllPages((pageIndex, pageSize) =>
      this.api
        .get<unknown>(ENDPOINT, { params: toParams(filter, { pageIndex, pageSize }), context: withInlineHandling() })
        .pipe(map((res) => asPaged<SpecialistDto>(res))),
    ).pipe(map((list) => list.map(toSpecialist)));
  }

  /** Totals per review status within a work area — one single-row page each, read from `count`. */
  counts(scope: CountsScope = { ...ANY_LOCATION, deletedOnly: false }): Observable<SpecialistCounts> {
    return deletedAwareCounts(scope.deletedOnly, (extra) => this.statusCounts(scope, extra));
  }

  /** One single-row page per status, read from `count`. */
  private statusCounts(location: AccountLocationFilter, extra: Record<string, unknown>): Observable<SpecialistCounts> {
    const countOf = (status: SpecialistStatus | null) =>
      this.api
        .get<unknown>(ENDPOINT, {
          params: {
            ...toParams({ ...NO_SPECIALIST_FILTER, status, countryId: location.countryId, governorateId: location.governorateId }, { pageIndex: 1, pageSize: 1 }),
            ...extra,
          },
          context: withInlineHandling(),
        })
        .pipe(map((res) => asPaged<SpecialistDto>(res).count));
    return forkJoin({
      all: countOf(null),
      ...(Object.fromEntries(SPECIALIST_STATUSES.map((s) => [s, countOf(s)])) as Record<SpecialistStatus, Observable<number>>),
    });
  }

  /** Join requests waiting for review in a country (`/admin/specialists/summary` → `pending`). */
  pendingCount(countryId: string | null): Observable<number> {
    return this.api
      .get<{ pending?: number | null } | null>(`${ENDPOINT}/summary`, { params: { countryId }, context: withInlineHandling() })
      .pipe(map((dto) => Math.max(0, Math.round(Number(dto?.pending) || 0))));
  }

  byId(id: string): Observable<Specialist> {
    return this.api.get<SpecialistDto>(`${ENDPOINT}/${id}`, { context: withInlineHandling() }).pipe(map(toSpecialist));
  }

  services(id: string): Observable<SpecialistService[]> {
    return this.api
      .get<unknown>(`${ENDPOINT}/${id}/services`, { context: withInlineHandling() })
      .pipe(map((res) => asList<SpecialistServiceDto>(res).map(toService)));
  }

  approve(id: string): Observable<Specialist | null> {
    return this.act(id, 'approve');
  }

  reject(id: string): Observable<Specialist | null> {
    return this.act(id, 'reject');
  }

  ban(id: string): Observable<Specialist | null> {
    return this.act(id, 'ban');
  }

  unban(id: string): Observable<Specialist | null> {
    return this.act(id, 'unban');
  }

  /** The backend answers with the updated record; `null` if it sent none. */
  private act(id: string, action: SpecialistAction): Observable<Specialist | null> {
    return this.api
      .post<SpecialistDto | null>(`${ENDPOINT}/${id}/${action}`, null, { context: withInlineHandling() })
      .pipe(map((dto) => (dto && typeof dto === 'object' && 'id' in dto ? toSpecialist(dto) : null)));
  }
}
