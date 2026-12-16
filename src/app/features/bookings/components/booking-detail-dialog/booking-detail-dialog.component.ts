import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, untracked } from '@angular/core';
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

  constructor() {
    // Addresses are per client — refetch only when the booking belongs to someone else.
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
