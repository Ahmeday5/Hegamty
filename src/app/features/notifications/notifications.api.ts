import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling, withSkipLoader } from '../../core/http/http-context.tokens';
import { Page, PageRequest, toPageMeta } from '../../core/models/page.model';
import { asPaged } from '../../core/utils/api-list.util';
import { parseApiDate } from '../../core/utils/api-date.util';
import {
  AccountNotification,
  AccountNotificationsPage,
  AdminNotification,
  Broadcast,
  BroadcastStatus,
  EntityType,
  NotificationAudience,
  RecipientType,
  SendNotification,
  SendResult,
  notificationTypeFromWire,
} from './notifications.models';

// ─────────── wire format ───────────

type Translations = Record<string, string | null> | null | undefined;

export interface AdminNotificationDto {
  id: number;
  type: string | null;
  title: string | null;
  body: string | null;
  entityType: string | null;
  entityId: number | null;
  countryId: number | null;
  countryName: string | null;
  isRead: boolean;
  createdAt: string | null;
}

interface AccountNotificationDto {
  id: number;
  type: string | null;
  title: string | null;
  body: string | null;
  titleTranslations?: Translations;
  bodyTranslations?: Translations;
  isRead: boolean;
  readAt: string | null;
  createdAt: string | null;
  sentByAdminName: string | null;
}

export interface BroadcastDto {
  broadcastId: string;
  title: string | null;
  body: string | null;
  titleTranslations?: Translations;
  bodyTranslations?: Translations;
  audience: string | null;
  recipientType: string | null;
  countryId: number | null;
  countryName: string | null;
  recipientsCount: number | null;
  readCount: number | null;
  status: string | null;
  sentByAdminName: string | null;
  createdAt: string | null;
  completedAt: string | null;
}

interface SendResultDto {
  broadcastId: string;
  recipientsCount: number | null;
  status: string | null;
}

/** Whose notifications — the path segment of `/admin/{owner}/{id}/notifications`. */
export type NotificationOwner = 'clients' | 'specialists' | 'drivers';

const ENTITY_TYPES: readonly EntityType[] = ['Booking', 'Specialist', 'Driver', 'Client', 'Complaint', 'Review', 'DriverReview', 'Subscription'];
const BROADCAST_STATUSES: readonly BroadcastStatus[] = ['Queued', 'Sending', 'Sent', 'Failed'];
const AUDIENCES: readonly NotificationAudience[] = ['Users', 'AllClients', 'AllSpecialists', 'AllDrivers', 'Everyone'];
const RECIPIENTS: readonly RecipientType[] = ['Client', 'Specialist', 'Driver'];

// ─────────── mapping ───────────

function pick<T extends string>(list: readonly T[], raw: string | null | undefined): T | null {
  const v = raw?.trim().toLowerCase() ?? '';
  return list.find((x) => x.toLowerCase() === v) ?? null;
}

function text(value: string | null | undefined, t?: Translations): string {
  return value?.trim() || t?.['ar']?.trim() || t?.['en']?.trim() || '';
}

export function toAdminNotification(dto: AdminNotificationDto): AdminNotification {
  return {
    id: String(dto.id),
    type: notificationTypeFromWire(dto.type),
    title: dto.title?.trim() ?? '',
    body: dto.body?.trim() ?? '',
    entityType: pick(ENTITY_TYPES, dto.entityType),
    entityId: dto.entityId && dto.entityId > 0 ? String(dto.entityId) : null,
    countryId: dto.countryId && dto.countryId > 0 ? String(dto.countryId) : null,
    countryName: dto.countryName?.trim() ?? '',
    read: !!dto.isRead,
    createdAt: parseApiDate(dto.createdAt),
  };
}

function toAccountNotification(dto: AccountNotificationDto): AccountNotification {
  return {
    id: String(dto.id),
    type: notificationTypeFromWire(dto.type),
    title: text(dto.title, dto.titleTranslations),
    body: text(dto.body, dto.bodyTranslations),
    read: !!dto.isRead,
    readAt: parseApiDate(dto.readAt),
    createdAt: parseApiDate(dto.createdAt),
    sentByAdminName: dto.sentByAdminName?.trim() ?? '',
  };
}

export function toBroadcast(dto: BroadcastDto): Broadcast {
  return {
    id: dto.broadcastId,
    title: text(dto.title, dto.titleTranslations),
    body: text(dto.body, dto.bodyTranslations),
    audience: pick(AUDIENCES, dto.audience) ?? 'Everyone',
    recipientType: pick(RECIPIENTS, dto.recipientType),
    countryName: dto.countryName?.trim() ?? '',
    recipientsCount: Math.max(0, Number(dto.recipientsCount) || 0),
    readCount: Math.max(0, Number(dto.readCount) || 0),
    status: pick(BROADCAST_STATUSES, dto.status) ?? 'Queued',
    sentByAdminName: dto.sentByAdminName?.trim() ?? '',
    createdAt: parseApiDate(dto.createdAt),
    completedAt: parseApiDate(dto.completedAt),
  };
}

function count(res: unknown): number {
  if (typeof res === 'number') return res;
  const c = (res as { count?: unknown } | null)?.count;
  return Math.max(0, Number(c) || 0);
}

/**
 * HTTP boundary for notifications. All calls use inline handling: the bell
 * polls silently and every screen shows its own errors (the backend's
 * `message`).
 */
@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private readonly api = inject(ApiService);
  private readonly silent = () => withSkipLoader(withInlineHandling());

  // ── admin (topbar bell) ──

  adminList(page: PageRequest, filter: { countryId?: string | null; unreadOnly?: boolean } = {}): Observable<Page<AdminNotification>> {
    const params = {
      PageIndex: page.pageIndex,
      PageSize: page.pageSize,
      countryId: filter.countryId ?? null,
      isRead: filter.unreadOnly ? false : null,
    };
    return this.api.get<unknown>('admin/notifications', { params, context: this.silent() }).pipe(
      map((res) => asPaged<AdminNotificationDto>(res)),
      map((paged) => ({ items: paged.data.map(toAdminNotification), page: toPageMeta(paged, page) })),
    );
  }

  unreadCount(countryId: string | null = null): Observable<number> {
    return this.api.get<unknown>('admin/notifications/unread-count', { params: { countryId }, context: this.silent() }).pipe(map(count));
  }

  markRead(id: string): Observable<void> {
    return this.api.put<unknown>(`admin/notifications/${id}/read`, null, { context: this.silent() }).pipe(map(() => undefined));
  }

  markAllRead(countryId: string | null = null): Observable<void> {
    return this.api
      .put<unknown>('admin/notifications/read-all', null, { params: { countryId }, context: this.silent() })
      .pipe(map(() => undefined));
  }

  remove(id: string): Observable<void> {
    return this.api.delete<unknown>(`admin/notifications/${id}`, { context: this.silent() }).pipe(map(() => undefined));
  }

  // ── account notifications (profile tabs) ──

  ofAccount(owner: NotificationOwner, id: string, page: PageRequest): Observable<AccountNotificationsPage> {
    const params = { PageIndex: page.pageIndex, PageSize: page.pageSize };
    return this.api.get<unknown>(`admin/${owner}/${id}/notifications`, { params, context: withInlineHandling() }).pipe(
      map((res) => {
        const paged = asPaged<AccountNotificationDto>(res);
        const unread = Number((res as { unreadCount?: unknown } | null)?.unreadCount);
        return {
          items: paged.data.map(toAccountNotification),
          count: paged.count,
          totalPages: Math.max(1, paged.totalPages),
          unreadCount: Number.isFinite(unread) ? unread : paged.data.filter((n) => !n.isRead).length,
        };
      }),
    );
  }

  // ── sending ──

  send(req: SendNotification): Observable<SendResult> {
    const body = {
      audience: req.audience,
      recipientType: req.audience === 'Users' ? req.recipientType : null,
      recipientIds: req.audience === 'Users' ? req.recipientIds.map(Number) : null,
      countryId: req.countryId ? Number(req.countryId) : null,
      governorateId: req.countryId && req.governorateId ? Number(req.governorateId) : null,
      title: req.title.trim(),
      body: req.body.trim(),
      titleTranslations: { ar: req.title.trim() },
      bodyTranslations: { ar: req.body.trim() },
    };
    return this.api.post<SendResultDto>('admin/notifications/send', body, { context: withInlineHandling() }).pipe(
      map((dto) => ({
        broadcastId: dto?.broadcastId ?? '',
        recipientsCount: Math.max(0, Number(dto?.recipientsCount) || 0),
        status: pick(BROADCAST_STATUSES, dto?.status) ?? 'Queued',
      })),
    );
  }

  audienceCount(audience: Exclude<NotificationAudience, 'Users'>, countryId: string | null, governorateId: string | null): Observable<number> {
    const params = { audience, countryId, governorateId: countryId ? governorateId : null };
    return this.api.get<unknown>('admin/notifications/audience-count', { params, context: this.silent() }).pipe(map(count));
  }

  broadcasts(page: PageRequest, countryId: string | null): Observable<Page<Broadcast>> {
    const params = { PageIndex: page.pageIndex, PageSize: page.pageSize, countryId };
    return this.api.get<unknown>('admin/notifications/broadcasts', { params, context: withInlineHandling() }).pipe(
      map((res) => asPaged<BroadcastDto>(res)),
      map((paged) => ({ items: paged.data.map(toBroadcast), page: toPageMeta(paged, page) })),
    );
  }
}
