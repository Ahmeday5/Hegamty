import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { parseApiDate } from '../../core/utils/api-date.util';
import { resolveAssetUrl } from '../../core/utils/asset-url.util';
import { NotificationType } from '../notifications/notifications.models';

// ─────────── models ───────────

export interface AdminProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  photoUrl: string | null;
  role: string;
  lastLoginAt: string | null;
  createdAt: string | null;
}

export interface ProfileUpdate {
  fullName: string;
  phone: string;
  /** New photo to upload; `null` keeps the current one. */
  photo: File | null;
  removePhoto: boolean;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface AdminSettings {
  /** Per notification type: `false` = muted for this admin. Missing = on. */
  notificationTypes: Partial<Record<NotificationType, boolean>>;
  soundEnabled: boolean;
  defaultCountryId: string | null;
}

// ─────────── wire format ───────────

interface AdminMeDto {
  id: string | null;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  role: string | null;
  lastLoginAt: string | null;
  createdAt: string | null;
}

interface AdminSettingsDto {
  notificationTypes: Record<string, unknown> | null;
  soundEnabled: boolean | null;
  defaultCountryId: number | null;
}

function toProfile(dto: AdminMeDto | null): AdminProfile {
  return {
    id: dto?.id ?? '',
    fullName: dto?.fullName?.trim() ?? '',
    email: dto?.email?.trim() ?? '',
    phone: dto?.phone?.trim() ?? '',
    photoUrl: resolveAssetUrl(dto?.photoUrl),
    role: dto?.role?.trim() ?? '',
    lastLoginAt: parseApiDate(dto?.lastLoginAt),
    createdAt: parseApiDate(dto?.createdAt),
  };
}

function toSettings(dto: AdminSettingsDto | null): AdminSettings {
  const types: Partial<Record<NotificationType, boolean>> = {};
  for (const [k, v] of Object.entries(dto?.notificationTypes ?? {})) {
    if (typeof v === 'boolean') types[k as NotificationType] = v;
  }
  return {
    notificationTypes: types,
    soundEnabled: dto?.soundEnabled ?? true,
    defaultCountryId: dto?.defaultCountryId && dto.defaultCountryId > 0 ? String(dto.defaultCountryId) : null,
  };
}

/** HTTP boundary for the signed-in admin's own account (`/admin/account/*`). Inline handling everywhere. */
@Injectable({ providedIn: 'root' })
export class AdminAccountApi {
  private readonly api = inject(ApiService);

  me(): Observable<AdminProfile> {
    return this.api.get<AdminMeDto>('admin/account/me', { context: withInlineHandling() }).pipe(map(toProfile));
  }

  /** `multipart/form-data` (it may carry a photo); the browser sets the boundary. */
  updateProfile(u: ProfileUpdate): Observable<AdminProfile> {
    const fd = new FormData();
    fd.append('FullName', u.fullName.trim());
    fd.append('Phone', u.phone.trim());
    if (u.photo) fd.append('Photo', u.photo, u.photo.name);
    fd.append('RemovePhoto', String(u.removePhoto && !u.photo));
    return this.api.put<AdminMeDto>('admin/account/profile', fd, { context: withInlineHandling() }).pipe(map(toProfile));
  }

  changePassword(body: PasswordChange, refreshToken: string | null): Observable<void> {
    return this.api
      .put<unknown>('admin/account/change-password', { ...body, refreshToken }, { context: withInlineHandling() })
      .pipe(map(() => undefined));
  }

  settings(): Observable<AdminSettings> {
    return this.api.get<AdminSettingsDto>('admin/account/settings', { context: withInlineHandling() }).pipe(map(toSettings));
  }

  updateSettings(s: AdminSettings): Observable<AdminSettings> {
    const body = {
      notificationTypes: s.notificationTypes,
      soundEnabled: s.soundEnabled,
      defaultCountryId: s.defaultCountryId ? Number(s.defaultCountryId) : null,
    };
    return this.api.put<AdminSettingsDto>('admin/account/settings', body, { context: withInlineHandling() }).pipe(map(toSettings));
  }
}
