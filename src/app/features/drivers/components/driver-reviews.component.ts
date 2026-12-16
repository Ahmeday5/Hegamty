import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { FORMAT_PIPES } from '../../../shared/pipes/format.pipes';
import { ToastService } from '../../../core/services/toast.service';
import { ApiError } from '../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../core/utils/api-error.util';
import { DriversApi } from '../drivers.api';
import { DriverReview } from '../drivers.models';

const PAGE_SIZE = 20;
const STARS = [5, 4, 3, 2, 1] as const;

/**
 * Technicians' ratings of a driver (`/admin/drivers/{id}/reviews`): average,
 * distribution and the list. The admin can hide an abusive review from the
 * driver's public rating (and show it again).
 */
@Component({
  selector: 'app-driver-reviews',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, AvatarComponent, ...FORMAT_PIPES],
  template: `
    <div class="panel">
      <div class="panel__head">
        <h3 class="panel__title">تقييمات الفنيين للسائق</h3>
        <button type="button" class="icon-btn icon-btn--outline icon-btn--green" data-tip="تحديث" aria-label="تحديث التقييمات"
          [disabled]="state() === 'loading'" [class.is-spinning]="state() === 'loading'" (click)="reload()">
          <app-icon name="refresh" [size]="15" />
        </button>
      </div>
      <div class="panel__body">
        @if (state() === 'error' && !items().length) {
          <div class="empty">
            <span class="empty__icon empty__icon--red"><app-icon name="alert" [size]="24" /></span>
            <p class="empty__title">{{ error() }}</p>
            <button type="button" class="btn btn-soft btn-sm" (click)="reload()"><app-icon name="refresh" [size]="13" /> إعادة المحاولة</button>
          </div>
        } @else if (state() === 'loading' && !items().length) {
          @for (r of [1, 2, 3]; track r) { <span class="skel dr-skel"></span> }
        } @else {
          <div class="dr-summary">
            <div class="dr-avg">
              <strong class="num">{{ average() | num: 1 }}</strong>
              <span class="dr-stars" aria-hidden="true">@for (s of [1, 2, 3, 4, 5]; track s) { <i [class.is-on]="s <= roundedAverage()">★</i> }</span>
              <small>{{ reviewsCount() | num }} تقييم</small>
            </div>
            <ul class="dr-dist">
              @for (s of stars; track s) {
                <li>
                  <span>{{ s }} ★</span>
                  <span class="dr-bar"><i [style.width.%]="share(s)"></i></span>
                  <span class="num">{{ distribution()[s] ?? 0 | num }}</span>
                </li>
              }
            </ul>
          </div>

          <ul class="dr-list">
            @for (r of items(); track r.id) {
              <li class="dr-item" [class.is-hidden]="r.hidden">
                <app-avatar [name]="r.specialistName" [src]="r.specialistPhotoUrl" [size]="34" />
                <div class="dr-item__body">
                  <div class="dr-item__top">
                    <a class="link-btn" [routerLink]="['/technicians', r.specialistId]">{{ r.specialistName }}</a>
                    <span class="dr-stars dr-stars--sm" [attr.aria-label]="r.rating + ' من 5'">@for (s of [1, 2, 3, 4, 5]; track s) { <i [class.is-on]="s <= r.rating">★</i> }</span>
                    <time>{{ r.createdAt | relTime }}</time>
                  </div>
                  @if (r.comment) { <p>{{ r.comment }}</p> } @else { <p class="muted">بدون تعليق</p> }
                  <span class="dr-item__meta">الحجز #{{ r.bookingId }} @if (r.hidden) { · <span class="chip chip--slate chip--xs">مخفي من التقييم العام</span> }</span>
                </div>
                <button type="button" class="btn btn-ghost btn-sm" [disabled]="busy().has(r.id)" (click)="toggleHidden(r)">
                  <app-icon [name]="r.hidden ? 'eye' : 'x'" [size]="13" /> {{ r.hidden ? 'إظهار' : 'إخفاء' }}
                </button>
              </li>
            } @empty {
              <li class="empty"><span class="empty__icon"><app-icon name="star" [size]="24" /></span><p class="empty__title">لا توجد تقييمات بعد</p></li>
            }
          </ul>

          @if (pageIndex() < totalPages()) {
            <div class="dr-more">
              <button type="button" class="btn btn-ghost btn-sm" [disabled]="state() === 'loading'" (click)="fetch(pageIndex() + 1)">عرض المزيد</button>
            </div>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .panel__head { display: flex; align-items: center; justify-content: space-between; }
    .dr-skel { display: block; height: 56px; margin-bottom: 8px; border-radius: 12px; }
    .dr-summary { display: grid; grid-template-columns: 160px 1fr; gap: 18px; align-items: center; padding-bottom: 14px; margin-bottom: 14px; border-bottom: 1px solid var(--brd); }
    @media (max-width: 560px) { .dr-summary { grid-template-columns: 1fr; } }
    .dr-avg { display: grid; justify-items: center; gap: 2px; }
    .dr-avg strong { font-size: 34px; font-weight: 800; color: var(--txt); line-height: 1; }
    .dr-avg small { font-size: 12px; color: var(--txt3); }
    .dr-stars i { font-style: normal; color: #d8dee2; font-size: 16px; }
    .dr-stars i.is-on { color: #f59e0b; }
    .dr-stars--sm i { font-size: 13px; }
    .dr-dist { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
    .dr-dist li { display: grid; grid-template-columns: 34px 1fr 36px; align-items: center; gap: 8px; font-size: 12px; color: var(--txt2); }
    .dr-bar { height: 8px; border-radius: 999px; background: var(--bg3); overflow: hidden; }
    .dr-bar i { display: block; height: 100%; background: #f59e0b; border-radius: inherit; }
    .dr-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .dr-item { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--brd); }
    .dr-item.is-hidden { opacity: 0.65; background: #f7f8f9; }
    .dr-item__body { flex: 1; min-width: 0; }
    .dr-item__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .dr-item__top time { margin-inline-start: auto; font-size: 11.5px; color: var(--txt3); }
    .dr-item__body p { margin: 4px 0 0; font-size: 13px; color: var(--txt2); white-space: pre-line; }
    .dr-item__meta { display: block; margin-top: 4px; font-size: 11.5px; color: var(--txt3); }
    .chip--xs { padding: 0 7px; font-size: 10.5px; }
    .dr-more { display: flex; justify-content: center; margin-top: 12px; }
  `],
})
export class DriverReviewsComponent {
  readonly driverId = input.required<string>();

  private readonly api = inject(DriversApi);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly stars = STARS;
  protected readonly items = signal<DriverReview[]>([]);
  protected readonly average = signal(0);
  protected readonly reviewsCount = signal(0);
  protected readonly distribution = signal<Partial<Record<number, number>>>({});
  protected readonly pageIndex = signal(1);
  protected readonly totalPages = signal(1);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  protected readonly roundedAverage = computed(() => Math.round(this.average()));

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

  protected share(stars: number): number {
    const total = Object.values(this.distribution()).reduce<number>((a, b) => a + (b ?? 0), 0);
    return total ? Math.round(((this.distribution()[stars] ?? 0) / total) * 100) : 0;
  }

  protected reload(): void {
    this.items.set([]);
    this.fetch(1);
  }

  protected fetch(page: number): void {
    this.req?.unsubscribe();
    this.state.set('loading');
    this.error.set(null);
    this.req = this.api
      .reviews(this.driverId(), { pageIndex: page, pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.items.update((list) => (page === 1 ? res.items : [...list, ...res.items]));
          this.average.set(res.average);
          this.reviewsCount.set(res.reviewsCount);
          this.distribution.set(res.distribution);
          this.pageIndex.set(page);
          this.totalPages.set(res.totalPages);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.error.set(apiErrorToMessage(err, 'تعذّر تحميل تقييمات السائق'));
          this.state.set('error');
        },
      });
  }

  protected toggleHidden(r: DriverReview): void {
    const next = !r.hidden;
    this.busy.update((s) => new Set(s).add(r.id));
    this.api
      .setReviewHidden(r.id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.done(r.id);
          this.items.update((list) => list.map((x) => (x.id === r.id ? { ...x, hidden: updated?.id ? updated.hidden : next } : x)));
          this.toast.success(next ? 'تم إخفاء التقييم من التقييم العام للسائق' : 'تم إظهار التقييم');
        },
        error: (err: ApiError) => {
          this.done(r.id);
          this.toast.error(apiErrorToMessage(err, 'تعذّر تحديث التقييم'));
        },
      });
  }

  private done(id: string): void {
    this.busy.update((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
  }
}
