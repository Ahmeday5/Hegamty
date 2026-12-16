import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { PaginationComponent } from '../../../shared/components/pagination/pagination.component';
import { FORMAT_PIPES } from '../../../shared/pipes/format.pipes';
import { ApiError } from '../../../core/models/api-response.model';
import { PageMeta } from '../../../core/models/page.model';
import { apiErrorToMessage } from '../../../core/utils/api-error.util';
import { BookingSheetService } from '../../bookings/booking-sheet.service';
import { DriversApi } from '../drivers.api';
import { DriverTrip, DriverTripStats, TRIP_STATUS_META } from '../drivers.models';

const PAGE_SIZES = [10, 20, 50] as const;

/** A driver's trips (`/admin/drivers/{id}/bookings`) with totals per state. */
@Component({
  selector: 'app-driver-trips',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, PaginationComponent, ...FORMAT_PIPES],
  template: `
    <div class="dt-stats">
      @for (s of statCards; track s.key) {
        <div class="dt-stat">
          <small>{{ s.label }}</small>
          <strong class="num">@if (stats(); as st) { {{ st[s.key] | num }} } @else { <span class="skel" style="width: 34px"></span> }</strong>
        </div>
      }
    </div>

    <div class="panel">
      <div class="panel__head">
        <h3 class="panel__title">رحلات السائق</h3>
        <button type="button" class="icon-btn icon-btn--outline icon-btn--green" data-tip="تحديث" aria-label="تحديث الرحلات"
          [disabled]="state() === 'loading'" [class.is-spinning]="state() === 'loading'" (click)="reload()">
          <app-icon name="refresh" [size]="15" />
        </button>
      </div>
      <div class="dtable-wrap" [attr.aria-busy]="state() === 'loading'">
        <table class="dtable" [class.is-stale]="state() === 'loading' && items().length">
          <thead>
            <tr><th>الحجز</th><th>الفني</th><th>العميل</th><th>المسار</th><th>الموعد</th><th>المسافة / الأجرة</th><th>الحالة</th></tr>
          </thead>
          <tbody>
            @if (state() === 'loading' && !items().length) {
              @for (r of [1, 2, 3, 4, 5]; track r) {
                <tr class="skel-row" aria-hidden="true">@for (c of [1, 2, 3, 4, 5, 6, 7]; track c) { <td><span class="skel" [style.width.px]="40 + ((r * 13 + c * 17) % 50)"></span></td> }</tr>
              }
            } @else if (state() === 'error') {
              <tr><td colspan="7">
                <div class="empty">
                  <span class="empty__icon empty__icon--red"><app-icon name="alert" [size]="24" /></span>
                  <p class="empty__title">{{ error() }}</p>
                  <button type="button" class="btn btn-soft btn-sm" (click)="reload()"><app-icon name="refresh" [size]="13" /> إعادة المحاولة</button>
                </div>
              </td></tr>
            } @else {
              @for (t of items(); track t.tripId) {
                <tr>
                  <td>
                    <button type="button" class="link-btn" (click)="openBooking(t)">#{{ t.bookingRef || t.bookingId }}</button>
                  </td>
                  <td><a class="link-btn" [routerLink]="['/technicians', t.specialistId]">{{ t.specialistName }}</a></td>
                  <td>{{ t.clientName }}</td>
                  <td class="dt-route">
                    <span><app-icon name="map-pin" [size]="11" /> {{ t.pickup || '—' }}</span>
                    <span><app-icon name="arrow-left" [size]="11" /> {{ t.destination || '—' }}</span>
                  </td>
                  <td class="muted">{{ t.bookingDate | arDate: true }}</td>
                  <td>
                    <div class="who__txt">
                      <strong class="num">@if (t.fare !== null) { {{ t.fare | num: 2 }} {{ t.currency }} } @else { — }</strong>
                      @if (t.distanceKm !== null) { <span>{{ t.distanceKm | num: 1 }} كم</span> }
                    </div>
                  </td>
                  <td><span class="chip chip--dot {{ meta[t.status].chip }}">{{ meta[t.status].label }}</span></td>
                </tr>
              } @empty {
                <tr><td colspan="7">
                  <div class="empty">
                    <span class="empty__icon"><app-icon name="car" [size]="24" /></span>
                    <p class="empty__title">لم ينفّذ السائق أي رحلة بعد</p>
                  </div>
                </td></tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (state() !== 'error' && page().count > page().pageSize) {
        <div class="dt-foot">
          <app-pagination [pageIndex]="page().pageIndex" [pageSize]="page().pageSize" [count]="page().count" [totalPages]="page().totalPages"
            [pageSizeOptions]="pageSizes" [disabled]="state() === 'loading'" (pageChange)="fetch($event, page().pageSize)" (pageSizeChange)="fetch(1, $event)" />
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: grid; gap: 14px; }
    .dt-stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; }
    @media (max-width: 760px) { .dt-stats { grid-template-columns: repeat(2, 1fr); } }
    .dt-stat { display: grid; gap: 2px; padding: 12px 14px; border-radius: 14px; background: var(--white); border: 1px solid var(--brd); }
    .dt-stat small { font-size: 11.5px; color: var(--txt3); }
    .dt-stat strong { font-size: 18px; font-weight: 800; color: var(--txt); }
    .dt-route { max-width: 260px; }
    .dt-route span { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--txt2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dt-foot { padding: 12px 14px 0; }
    .panel__head { display: flex; align-items: center; justify-content: space-between; }
  `],
})
export class DriverTripsComponent {
  readonly driverId = input.required<string>();

  private readonly api = inject(DriversApi);
  private readonly sheet = inject(BookingSheetService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly meta = TRIP_STATUS_META;
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly statCards: { key: keyof DriverTripStats; label: string }[] = [
    { key: 'total', label: 'إجمالي الرحلات' },
    { key: 'completed', label: 'المكتملة' },
    { key: 'inProgress', label: 'الجارية' },
    { key: 'cancelled', label: 'الملغاة' },
    { key: 'rejected', label: 'المرفوضة' },
  ];

  protected readonly items = signal<DriverTrip[]>([]);
  protected readonly page = signal<PageMeta>({ pageIndex: 1, pageSize: PAGE_SIZES[0], count: 0, totalPages: 1 });
  protected readonly stats = signal<DriverTripStats | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal<string | null>(null);

  private req: Subscription | null = null;

  constructor() {
    effect(
      () => {
        this.driverId();
        untracked(() => this.reload());
      },
      { allowSignalWrites: true },
    );
  }

  protected reload(): void {
    this.items.set([]);
    this.fetch(1, this.page().pageSize);
    this.stats.set(null);
    this.api
      .tripStats(this.driverId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (s) => this.stats.set(s), error: () => this.stats.set(null) });
  }

  protected fetch(pageIndex: number, pageSize: number): void {
    this.req?.unsubscribe();
    this.state.set('loading');
    this.error.set(null);
    this.req = this.api
      .trips(this.driverId(), { pageIndex, pageSize })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.items.set(res.items);
          this.page.set(res.page);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.error.set(apiErrorToMessage(err, 'تعذّر تحميل رحلات السائق'));
          this.state.set('error');
        },
      });
  }

  protected openBooking(t: DriverTrip): void {
    this.sheet.openById(t.bookingId, { clientId: null, specialistId: t.specialistId });
  }
}
