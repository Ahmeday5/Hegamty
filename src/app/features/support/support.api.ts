import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { ApiError } from '../../core/models/api-response.model';
import { Page, PageRequest, toPageMeta } from '../../core/models/page.model';
import { asPaged } from '../../core/utils/api-list.util';
import { parseApiDate } from '../../core/utils/api-date.util';
import { resolveAssetUrl } from '../../core/utils/asset-url.util';
import { BACKEND_FEATURES } from '../../core/config/backend-features';
import {
  Complaint,
  ComplaintFilter,
  ComplaintSender,
  ComplaintStatus,
  ComplaintSummary,
  ComplaintType,
  ComplaintUpdate,
  ComplaintUserType,
  EMPTY_SUPPORT_INFO,
  SupportInfo,
} from './support.models';

// ─────────── wire format ───────────

interface SupportInfoDto {
  phone: string | null;
  whatsApp: string | null;
  email: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  workingHours: string | null;
}

interface ComplaintDto {
  id: number;
  /** `Complaint` | `Suggestion`. */
  type: string | null;
  bookingId: number | null;
  subject: string | null;
  message: string | null;
  /** `Open` | `InProgress` | `Resolved`. */
  status: string | null;
  adminReply: string | null;
  repliedAt: string | null;
  createdAt: string | null;
  // Behind `BACKEND_FEATURES.complaintSender`:
  userType?: string | null;
  userId?: number | null;
  userName?: string | null;
  userPhone?: string | null;
  userImageUrl?: string | null;
  countryId?: number | null;
  countryName?: string | null;
  bookingRef?: string | null;
  repliedByAdminName?: string | null;
}

interface ComplaintSummaryDto {
  total: number | null;
  open: number | null;
  inProgress: number | null;
  resolved: number | null;
  complaints: number | null;
  suggestions: number | null;
}

const TYPE_TO_WIRE: Record<ComplaintType, string> = { complaint: 'Complaint', suggestion: 'Suggestion' };
const STATUS_TO_WIRE: Record<ComplaintStatus, string> = { open: 'Open', inProgress: 'InProgress', resolved: 'Resolved' };
const USER_TYPE_TO_WIRE: Record<ComplaintUserType, string> = { client: 'Client', specialist: 'Specialist', driver: 'Driver' };

// ─────────── mapping ───────────

function optNum(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toInfo(dto: SupportInfoDto | null | undefined): SupportInfo {
  if (!dto) return EMPTY_SUPPORT_INFO;
  return {
    phone: dto.phone?.trim() ?? '',
    whatsApp: dto.whatsApp?.trim() ?? '',
    email: dto.email?.trim() ?? '',
    address: dto.address?.trim() ?? '',
    latitude: optNum(dto.latitude),
    longitude: optNum(dto.longitude),
    workingHours: dto.workingHours?.trim() ?? '',
  };
}

/** Empty strings go as `null` so the backend clears the field rather than storing "". */
function toInfoBody(info: SupportInfo): SupportInfoDto {
  const s = (v: string) => v.trim() || null;
  return {
    phone: s(info.phone),
    whatsApp: s(info.whatsApp),
    email: s(info.email),
    address: s(info.address),
    latitude: info.latitude,
    longitude: info.longitude,
    workingHours: s(info.workingHours),
  };
}

/** Case-insensitive; unknown values read as a complaint (the stricter reading). */
function typeFromWire(raw: string | null | undefined): ComplaintType {
  return raw?.trim().toLowerCase() === 'suggestion' ? 'suggestion' : 'complaint';
}

function statusFromWire(raw: string | null | undefined): ComplaintStatus {
  switch (raw?.trim().toLowerCase()) {
    case 'inprogress':
      return 'inProgress';
    case 'resolved':
      return 'resolved';
    default:
      return 'open';
  }
}

function userTypeFromWire(raw: string | null | undefined): ComplaintUserType | null {
  const v = raw?.trim().toLowerCase();
  return v === 'client' || v === 'specialist' || v === 'driver' ? v : null;
}

function toSender(dto: ComplaintDto): ComplaintSender | null {
  if (!BACKEND_FEATURES.complaintSender) return null;
  if (!dto.userName && !dto.userId) return null;
  return {
    type: userTypeFromWire(dto.userType),
    id: dto.userId && dto.userId > 0 ? String(dto.userId) : null,
    name: dto.userName?.trim() || '—',
    phone: dto.userPhone?.trim() ?? '',
    imageUrl: resolveAssetUrl(dto.userImageUrl),
    countryName: dto.countryName?.trim() ?? '',
  };
}

function toComplaint(dto: ComplaintDto): Complaint {
  return {
    id: String(dto.id),
    type: typeFromWire(dto.type),
    bookingId: dto.bookingId && dto.bookingId > 0 ? String(dto.bookingId) : null,
    subject: dto.subject?.trim() ?? '',
    message: dto.message?.trim() ?? '',
    status: statusFromWire(dto.status),
    adminReply: dto.adminReply?.trim() ?? '',
    repliedAt: parseApiDate(dto.repliedAt),
    createdAt: parseApiDate(dto.createdAt),
    sender: toSender(dto),
    bookingRef: dto.bookingRef?.trim() ?? '',
    repliedByAdminName: dto.repliedByAdminName?.trim() ?? '',
  };
}

const n0 = (v: number | null | undefined) => Math.max(0, Math.round(Number(v) || 0));

/**
 * HTTP boundary for support info and complaints. Everything uses inline
 * handling: the pages render their own loading / error states and show the
 * backend's `message` on failures.
 */
@Injectable({ providedIn: 'root' })
export class SupportApi {
  private readonly api = inject(ApiService);

  /**
   * Never-saved info reads as empty (whether `null` or 404). Uses the admin
   * read path once served (`BACKEND_FEATURES.adminSupportRead`), else the public one.
   */
  getInfo(): Observable<SupportInfo> {
    const path = BACKEND_FEATURES.adminSupportRead ? 'admin/support' : 'support';
    return this.api.get<SupportInfoDto | null>(path, { context: withInlineHandling() }).pipe(
      map(toInfo),
      catchError((err: ApiError) => (err?.status === 404 ? of(EMPTY_SUPPORT_INFO) : throwError(() => err))),
    );
  }

  /** Uses the saved record when the server returns it, else what was sent. */
  updateInfo(info: SupportInfo): Observable<SupportInfo> {
    const body = toInfoBody(info);
    return this.api
      .put<SupportInfoDto | null>('admin/support', body, { context: withInlineHandling() })
      .pipe(map((dto) => toInfo(dto && typeof dto === 'object' && 'phone' in dto ? dto : body)));
  }

  complaints(filter: ComplaintFilter, page: PageRequest): Observable<Page<Complaint>> {
    const params: Record<string, unknown> = {
      PageIndex: page.pageIndex,
      PageSize: page.pageSize,
      status: filter.status ? STATUS_TO_WIRE[filter.status] : null,
      userType: filter.userType ? USER_TYPE_TO_WIRE[filter.userType] : null,
      countryId: filter.countryId,
      ...(BACKEND_FEATURES.complaintFilters
        ? {
            type: filter.type ? TYPE_TO_WIRE[filter.type] : null,
            search: filter.search?.trim() || null,
            fromDate: filter.fromDate,
            toDate: filter.toDate,
          }
        : {}),
    };
    return this.api.get<unknown>('admin/complaints', { params, context: withInlineHandling() }).pipe(
      map((res) => asPaged<ComplaintDto>(res)),
      map((paged) => ({ items: paged.data.map(toComplaint), page: toPageMeta(paged, page) })),
    );
  }

  /** Totals for the KPIs; only called with `BACKEND_FEATURES.complaintsSummary`. */
  summary(filter: Pick<ComplaintFilter, 'countryId' | 'userType' | 'type'>): Observable<ComplaintSummary> {
    const params = {
      countryId: filter.countryId,
      userType: filter.userType ? USER_TYPE_TO_WIRE[filter.userType] : null,
      type: filter.type ? TYPE_TO_WIRE[filter.type] : null,
    };
    return this.api.get<ComplaintSummaryDto | null>('admin/complaints/summary', { params, context: withInlineHandling() }).pipe(
      map((dto) => ({
        total: n0(dto?.total),
        open: n0(dto?.open),
        inProgress: n0(dto?.inProgress),
        resolved: n0(dto?.resolved),
        complaints: n0(dto?.complaints),
        suggestions: n0(dto?.suggestions),
      })),
    );
  }

  complaint(id: string): Observable<Complaint> {
    return this.api.get<ComplaintDto>(`admin/complaints/${id}`, { context: withInlineHandling() }).pipe(map(toComplaint));
  }

  /** Answers with the updated complaint when the server sends it, otherwise re-reads it. */
  updateComplaint(id: string, body: ComplaintUpdate): Observable<Complaint | null> {
    return this.api
      .put<ComplaintDto | null>(
        `admin/complaints/${id}`,
        { status: STATUS_TO_WIRE[body.status], reply: body.reply.trim() || null },
        { context: withInlineHandling() },
      )
      .pipe(map((dto) => (dto && typeof dto === 'object' && 'id' in dto ? toComplaint(dto) : null)));
  }
}
