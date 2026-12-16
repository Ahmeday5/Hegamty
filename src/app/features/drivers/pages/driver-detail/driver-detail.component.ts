import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { formatDate } from '../../../../shared/utils/format.util';
import { RecordLoader } from '../../../../core/utils/record-loader';
import { AccountHeroComponent, HeroStat } from '../../../accounts/components/account-hero/account-hero.component';
import { AccountTab, AccountTabsComponent } from '../../../accounts/components/account-tabs/account-tabs.component';
import { AccountDocument, AccountDocumentsComponent } from '../../../accounts/components/account-documents/account-documents.component';
import { AccountPlaceComponent } from '../../../accounts/components/account-place/account-place.component';
import { ActivityNotificationsComponent } from '../../../accounts/components/activity/activity-notifications.component';
import { AccountDeleteService } from '../../../accounts/account-delete.service';
import { formatGeoPoint, mapsUrl } from '../../../accounts/account-profile';
import { SendNotificationDialogComponent } from '../../../notifications/components/send-notification-dialog/send-notification-dialog.component';
import { DriverTripsComponent } from '../../components/driver-trips.component';
import { DriverReviewsComponent } from '../../components/driver-reviews.component';
import {
  DRIVER_ACTIVITY_META,
  DRIVER_AVAILABILITY_META,
  Driver,
  activityOf,
  availabilityOf,
  vehicleColorSwatch,
} from '../../drivers.models';
import { DRIVER_PIPES } from '../../drivers.pipes';
import { DriversApi } from '../../drivers.api';
import { DriverActionsService } from '../../driver-actions.service';

type Tab = 'overview' | 'trips' | 'reviews' | 'notifications';

const isNumericId = (id: string) => /^\d+$/.test(id);

/**
 * Driver profile: identity, work area, vehicle and documents, account state,
 * trips, technicians' ratings and the notifications the driver received.
 * The admin can ban / lift a ban, send a notification and delete the account.
 */
@Component({
  selector: 'app-driver-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    IconComponent,
    AccountPlaceComponent,
    ActivityNotificationsComponent,
    SendNotificationDialogComponent,
    DriverTripsComponent,
    DriverReviewsComponent,
    AccountHeroComponent,
    AccountTabsComponent,
    AccountDocumentsComponent,
    ...FORMAT_PIPES,
    ...DRIVER_PIPES,
  ],
  templateUrl: './driver-detail.component.html',
  styleUrl: './driver-detail.component.scss',
})
export class DriverDetailComponent {
  /** Route param. */
  readonly id = input.required<string>();
  /** `?tab=` keeps the selected tab deep-linkable. */
  readonly tab = input<string>();

  private readonly api = inject(DriversApi);
  private readonly actions = inject(DriverActionsService);
  private readonly router = inject(Router);
  private readonly deleter = inject(AccountDeleteService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly activityMeta = DRIVER_ACTIVITY_META;
  protected readonly availabilityMeta = DRIVER_AVAILABILITY_META;
  protected readonly activityOf = activityOf;
  protected readonly availabilityOf = availabilityOf;
  protected readonly colorSwatch = vehicleColorSwatch;
  protected readonly mapsUrl = mapsUrl;
  protected readonly formatGeoPoint = formatGeoPoint;
  protected readonly sending = signal(false);

  protected readonly record = new RecordLoader<Driver>((id) => this.api.byId(id), {
    destroyRef: this.destroyRef,
    errorMessage: 'تعذّر تحميل بيانات السائق',
    isValidId: isNumericId,
  });

  protected readonly driver = this.record.value;
  protected readonly busy = computed(() => {
    const d = this.driver();
    return !!d && this.actions.busy().has(d.id);
  });
  protected readonly deleting = computed(() => {
    const d = this.driver();
    return !!d && this.deleter.busy().has(d.id);
  });
  /** Completed share of all trips, 0–100. */
  protected readonly completionRate = computed(() => {
    const t = this.driver()?.trips;
    return t?.total ? Math.round((t.completed / t.total) * 100) : 0;
  });

  protected readonly tabs = computed<AccountTab<Tab>[]>(() => [
    { id: 'overview', label: 'نظرة عامة', icon: 'grid' },
    { id: 'trips', label: 'الرحلات', icon: 'car', count: this.driver()?.trips.total || undefined },
    { id: 'reviews', label: 'التقييمات', icon: 'star', count: this.driver()?.reviewsCount || undefined },
    { id: 'notifications', label: 'الإشعارات', icon: 'bell' },
  ]);
  protected readonly activeTab = computed<Tab>(() => {
    const t = this.tab();
    return this.tabs().some((x) => x.id === t) ? (t as Tab) : 'overview';
  });

  protected readonly heroStats = computed<HeroStat[]>(() => {
    const d = this.driver();
    if (!d) return [];
    return [
      { label: 'الرحلات', value: String(d.trips.total) },
      { label: 'التقييم', value: d.reviewsCount ? `${d.rating.toFixed(1)} ★` : null },
      { label: 'رقم اللوحة', value: d.vehicle.plate || null },
      { label: 'تاريخ التسجيل', value: d.createdAt ? formatDate(d.createdAt) : null },
    ];
  });

  protected readonly documents = computed<AccountDocument[]>(() => {
    const d = this.driver();
    if (!d) return [];
    return [
      { key: 'photo', label: 'الصورة الشخصية', url: d.photoUrl, icon: 'user' },
      { key: 'vehicle', label: 'صورة المركبة', url: d.documents.vehicleImage, icon: 'car' },
      { key: 'idFront', label: 'البطاقة — الوجه', url: d.documents.nationalIdFront, icon: 'shield' },
      { key: 'idBack', label: 'البطاقة — الظهر', url: d.documents.nationalIdBack, icon: 'shield' },
      { key: 'licenseFront', label: 'رخصة المركبة — الوجه', url: d.documents.vehicleLicenseFront, icon: 'file' },
      { key: 'licenseBack', label: 'رخصة المركبة — الظهر', url: d.documents.vehicleLicenseBack, icon: 'file' },
    ];
  });

  constructor() {
    effect(
      () => {
        const id = this.id();
        untracked(() => this.record.load(id));
      },
      { allowSignalWrites: true },
    );
  }

  protected selectTab(tab: Tab): void {
    this.router.navigate([], { queryParams: { tab: tab === 'overview' ? null : tab }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected reload(): void {
    this.record.reload();
  }

  protected async remove(): Promise<void> {
    const d = this.driver();
    if (d && (await this.deleter.remove('drivers', d.id, d.fullName))) void this.router.navigate(['/drivers']);
  }

  protected async toggleBan(): Promise<void> {
    const d = this.driver();
    if (!d) return;
    const updated = await this.actions.toggleBan(d);
    if (updated) this.record.set(updated);
  }
}
