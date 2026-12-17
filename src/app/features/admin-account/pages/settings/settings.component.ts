import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage, apiFieldErrors } from '../../../../core/utils/api-error.util';
import { CountryOptionsService } from '../../../countries/country-options.service';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { AdminNotificationsStore } from '../../../notifications/admin-notifications.store';
import { NOTIFICATION_TYPE_META, NotificationType } from '../../../notifications/notifications.models';
import { AdminAccountApi, AdminSettings } from '../../admin-account.api';

/** Only the types the backend actually sends to admins (contract, table 1.3), grouped. */
const GROUPS: { title: string; types: NotificationType[] }[] = [
  { title: 'الحجوزات', types: ['BookingCreated', 'BookingCancelled'] },
  { title: 'الحسابات', types: ['SpecialistRegistered', 'DriverRegistered'] },
  { title: 'الاشتراكات', types: ['SubscriptionCreated', 'SubscriptionExpiring'] },
  { title: 'التقييمات', types: ['ReviewCreated', 'DriverReviewCreated'] },
  { title: 'الدعم', types: ['ComplaintCreated'] },
];

/**
 * The admin's own preferences (`/admin/account/settings`): which events
 * notify them (toast + sound — muted ones still appear in the list), the
 * notification sound, and the country the dashboard opens on.
 */
@Component({
  selector: 'app-admin-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, SelectComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class AdminSettingsComponent {
  private readonly api = inject(AdminAccountApi);
  private readonly bell = inject(AdminNotificationsStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly groups = GROUPS;
  protected readonly typeMeta = NOTIFICATION_TYPE_META;
  protected readonly countryOptions = inject(CountryOptionsService);

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  private readonly saved = signal<AdminSettings | null>(null);
  protected readonly draft = signal<AdminSettings | null>(null);
  protected readonly dirty = computed(() => JSON.stringify(this.saved()) !== JSON.stringify(this.draft()));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.loadError.set(null);
    this.api
      .settings()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.saved.set(s);
          this.draft.set(structuredClone(s));
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.loadError.set(apiErrorToMessage(err, 'تعذّر تحميل الإعدادات'));
          this.state.set('error');
        },
      });
  }

  protected isOn(type: NotificationType): boolean {
    return this.draft()?.notificationTypes[type] !== false;
  }

  protected toggle(type: NotificationType): void {
    this.draft.update((d) => (d ? { ...d, notificationTypes: { ...d.notificationTypes, [type]: !this.isOn(type) } } : d));
  }

  protected setGroup(types: NotificationType[], on: boolean): void {
    this.draft.update((d) => {
      if (!d) return d;
      const next = { ...d.notificationTypes };
      for (const t of types) next[t] = on;
      return { ...d, notificationTypes: next };
    });
  }

  protected setSound(on: boolean): void {
    this.draft.update((d) => (d ? { ...d, soundEnabled: on } : d));
  }

  protected setCountry(id: string | number | null): void {
    this.draft.update((d) => (d ? { ...d, defaultCountryId: id === null ? null : String(id) } : d));
  }

  protected reset(): void {
    const s = this.saved();
    if (s) this.draft.set(structuredClone(s));
  }

  protected save(): void {
    const d = this.draft();
    if (!d || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.fieldErrors.set({});
    this.api
      .updateSettings(d)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          const applied = s;
          this.saving.set(false);
          this.saved.set(applied);
          this.draft.set(structuredClone(applied));
          this.bell.applySettings(applied);
          this.toast.success('تم حفظ الإعدادات');
        },
        error: (err: ApiError) => {
          this.saving.set(false);
          const fields = apiFieldErrors(err);
          this.fieldErrors.set(fields);
          const message = apiErrorToMessage(err, 'تعذّر حفظ الإعدادات', { withFields: false });
          this.saveError.set(Object.values(fields).includes(message) ? null : message);
        },
      });
  }
}
