import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage, apiFieldErrors } from '../../../../core/utils/api-error.util';
import { BookingsApi } from '../../bookings.api';
import { BookingSheetService } from '../../booking-sheet.service';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AvatarComponent } from '../../../../shared/components/avatar/avatar.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { RecordLoader } from '../../../../core/utils/record-loader';
import { COUNTRY_PIPES } from '../../../countries/country.pipes';
import { AccountPlaceComponent } from '../../../accounts/components/account-place/account-place.component';
import { formatGeoPoint, mapsUrl } from '../../../accounts/account-profile';
import { ClientsApi } from '../../../clients/clients.api';
import { ClientAddress } from '../../../clients/clients.models';
import { MinutesPipe } from '../../../services/service-catalog.pipes';
import { BOOKING_STATUS_META, Booking, CANCELLED_BY_LABELS, PAYMENT_META, SERVICE_LOCATION_META, TRIP_STATUS_LABELS } from '../../bookings.models';
import { BOOKING_PIPES } from '../../bookings.pipes';

/**
 * Read-only booking sheet: where the session happens, services with their
 * prices and lengths, the price breakdown (services + transport = total; the
 * driver's fare is shown apart and never added), payment, notes, the parties
 * and the session address. The booking comes from the list that opened it;
 * the address is the one embedded in the response when present, otherwise
 * resolved from the client's saved addresses (`addressId`). Sessions at the
 * technician's place have no address at all.
 */
@Component({
  selector: 'app-booking-detail-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    FormsModule,
    NgTemplateOutlet,
    IconComponent,
    AvatarComponent,
    ModalComponent,
    AccountPlaceComponent,
    MinutesPipe,
    ...FORMAT_PIPES,
    ...COUNTRY_PIPES,
    ...BOOKING_PIPES,
  ],
  templateUrl: './booking-detail-dialog.component.html',
  styleUrl: './booking-detail-dialog.component.scss',
})
export class BookingDetailDialogComponent {
  /** The booking to show; `null` = closed. */
  readonly booking = input<Booking | null>(null);
  readonly closed = output<void>();

  private readonly clients = inject(ClientsApi);
  private readonly bookingsApi = inject(BookingsApi);
  private readonly sheet = inject(BookingSheetService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  // ── admin cancellation ──
  protected readonly cancelOpen = signal(false);
  protected readonly cancelReason = signal('');
  protected readonly cancelling = signal(false);
  protected readonly cancelError = signal<string | null>(null);
  protected readonly cancelFieldError = signal<string | null>(null);
  protected readonly cancellable = computed(() => {
    const st = this.booking()?.status;
    return st === 'pending' || st === 'confirmed';
  });

  protected readonly statusMeta = BOOKING_STATUS_META;
  protected readonly paymentMeta = PAYMENT_META;
  protected readonly locationMeta = SERVICE_LOCATION_META;
  protected tripLabel(raw: string): string {
    return TRIP_STATUS_LABELS[raw.toLowerCase()] ?? (raw || 'معيّن');
  }
  protected cancelledByLabel(raw: string): string {
    return CANCELLED_BY_LABELS[raw.toLowerCase()] ?? raw;
  }
  protected readonly mapsUrl = mapsUrl;
  protected readonly formatGeoPoint = formatGeoPoint;

  protected readonly addresses = new RecordLoader<ClientAddress[]>((clientId) => this.clients.addresses(clientId), {
    destroyRef: inject(DestroyRef),
    errorMessage: 'تعذّر تحميل عنوان الحجز',
  });

  protected readonly address = computed(() => {
    const b = this.booking();
    if (!b || b.serviceLocation === 'atSpecialist') return null;
    if (b.address) return b.address;
    const id = b.addressId;
    return id ? (this.addresses.value()?.find((a) => a.id === id) ?? null) : null;
  });

  /** Country id the amounts are priced in (the client's). */
  protected readonly currencyOf = computed(() => this.booking()?.client.place.country?.id ?? '');

  private lastClientId: string | null = null;

  protected startCancel(): void {
    this.cancelOpen.set(true);
    this.cancelReason.set('');
    this.cancelError.set(null);
    this.cancelFieldError.set(null);
  }

  protected confirmCancel(): void {
    const b = this.booking();
    if (!b || this.cancelling()) return;
    this.cancelling.set(true);
    this.cancelError.set(null);
    this.cancelFieldError.set(null);
    this.bookingsApi
      .cancel(b.id, this.cancelReason())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.cancelling.set(false);
          this.cancelOpen.set(false);
          this.sheet.replace(updated);
          this.toast.success(`تم إلغاء الحجز #${updated.id}`);
        },
        error: (err: ApiError) => {
          this.cancelling.set(false);
          this.cancelFieldError.set(apiFieldErrors(err)['reason'] ?? null);
          this.cancelError.set(apiErrorToMessage(err, 'تعذّر إلغاء الحجز', { withFields: false }));
        },
      });
  }

  constructor() {
    // Addresses are per client — refetch only when the booking belongs to someone else.
    // Another booking (or closed) → drop a half-filled cancel form.
    effect(
      () => {
        this.booking()?.id;
        untracked(() => this.cancelOpen.set(false));
      },
      { allowSignalWrites: true },
    );
    effect(
      () => {
        const b = this.booking();
        // Nothing to look up when the address came with the booking, or the session is at the technician's.
        if (!b?.addressId || b.address || b.serviceLocation === 'atSpecialist' || b.client.id === this.lastClientId) return;
        this.lastClientId = b.client.id;
        untracked(() => this.addresses.load(b.client.id));
      },
      { allowSignalWrites: true },
    );
  }
}
