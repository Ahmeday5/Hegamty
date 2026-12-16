import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { NotificationOwner, NotificationsApi } from '../../../notifications/notifications.api';
import { AccountNotification, NOTIFICATION_TYPE_META, RecipientType } from '../../../notifications/notifications.models';
import { SendNotificationDialogComponent } from '../../../notifications/components/send-notification-dialog/send-notification-dialog.component';

const PAGE_SIZE = 20;

const RECIPIENT_OF: Record<NotificationOwner, RecipientType> = { clients: 'Client', specialists: 'Specialist', drivers: 'Driver' };

/**
 * In-app notifications an account received (`/admin/{owner}/{id}/notifications`),
 * newest first with "load more". Read-only — read state belongs to the
 * account owner — plus a button to send this account a new notification.
 */
@Component({
  selector: 'app-activity-notifications',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SendNotificationDialogComponent, ...FORMAT_PIPES],
  template: `
    <div class="panel">
      <div class="panel__head">
        <div>
          <h3 class="panel__title">إشعارات التطبيق</h3>
          <p class="panel__sub">
            الإشعارات التي وصلت إلى هذا الحساب داخل التطبيق
            @if (state() === 'ready' && count()) { · {{ count() | num }} إشعار، منها {{ unread() | num }} غير مقروء }
          </p>
        </div>
        <div class="head-actions">
          <button type="button" class="icon-btn icon-btn--outline icon-btn--green" data-tip="تحديث" aria-label="تحديث الإشعارات"
            [disabled]="state() === 'loading'" [class.is-spinning]="state() === 'loading'" (click)="reload()">
            <app-icon name="refresh" [size]="15" />
          </button>
          <button type="button" class="btn btn-soft btn-sm" (click)="sending.set(true)">
            <app-icon name="send" [size]="14" /> إشعار جديد
          </button>
        </div>
      </div>
      <div class="panel__body">
        @if (state() === 'error' && !items().length) {
          <div class="empty">
            <span class="empty__icon"><app-icon name="alert" [size]="24" /></span>
            <p class="empty__title">{{ error() }}</p>
            <button type="button" class="btn btn-soft btn-sm" (click)="reload()"><app-icon name="refresh" [size]="13" /> إعادة المحاولة</button>
          </div>
        } @else if (state() === 'loading' && !items().length) {
          <ul class="notes" aria-hidden="true">
            @for (r of [1, 2, 3, 4]; track r) { <li class="note"><span class="skel note__skel"></span></li> }
          </ul>
        } @else {
          <ul class="notes">
            @for (n of items(); track n.id; let i = $index) {
              <li class="note fx" [class.is-unread]="!n.read" [style.--d]="i % 10">
                <span class="tile tile--sm tile--{{ meta[n.type].tone }}"><app-icon [name]="meta[n.type].icon" [size]="15" /></span>
                <div class="note__body">
                  <div class="note__top"><strong>{{ n.title || meta[n.type].label }}</strong><time>{{ n.createdAt | relTime }}</time></div>
                  @if (n.body) { <p>{{ n.body }}</p> }
                  <span class="note__meta">
                    {{ meta[n.type].label }}
                    @if (n.sentByAdminName) { · أرسلها {{ n.sentByAdminName }} }
                    · {{ n.read ? 'مقروء' : 'غير مقروء' }}
                  </span>
                </div>
                @if (!n.read) { <span class="note__dot" aria-label="غير مقروء"></span> }
              </li>
            } @empty {
              <li class="empty"><span class="empty__icon"><app-icon name="bell" [size]="24" /></span><p class="empty__title">لا توجد إشعارات</p></li>
            }
          </ul>
          @if (hasMore()) {
            <div class="more">
              <button type="button" class="btn btn-ghost btn-sm" [disabled]="state() === 'loading'" (click)="loadMore()">
                @if (state() === 'loading') { <span class="spinner-border spinner-border-sm" aria-hidden="true"></span> }
                عرض المزيد
              </button>
            </div>
          }
        }
      </div>
    </div>

    <app-send-notification-dialog [open]="sending()" [recipient]="recipient()" (closed)="sending.set(false)" (sent)="reload()" />
  `,
  styles: [`
    :host { display: block; }
    .head-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .notes { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .note { position: relative; display: flex; gap: 12px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--brd); transition: border-color 0.2s; }
    .note:hover { border-color: #cfe3e5; }
    .note.is-unread { background: #f3fafa; border-color: #c9e4e6; }
    .note.is-unread .note__top { padding-inline-end: 18px; }
    .note__skel { display: block; width: 100%; height: 46px; border-radius: 10px; }
    .note__body { flex: 1; min-width: 0; }
    .note__body p { margin: 3px 0 0; font-size: 13px; color: var(--txt2); white-space: pre-line; }
    .note__meta { display: block; margin-top: 4px; font-size: 11.5px; color: var(--txt3); }
    .note__top { display: flex; justify-content: space-between; gap: 12px; }
    .note__top strong { font-size: 13.5px; }
    .note__top time { font-size: 11.5px; color: var(--txt3); white-space: nowrap; }
    .note__dot { position: absolute; top: 14px; inset-inline-end: 14px; width: 8px; height: 8px; border-radius: 50%; background: var(--pr); box-shadow: 0 0 0 4px var(--pr-ring); }
    .more { display: flex; justify-content: center; margin-top: 12px; }
  `],
})
export class ActivityNotificationsComponent {
  readonly owner = input.required<NotificationOwner>();
  readonly accountId = input.required<string>();
  /** Shown in the send dialog. */
  readonly accountName = input<string>('');

  private readonly api = inject(NotificationsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly meta = NOTIFICATION_TYPE_META;
  protected readonly items = signal<AccountNotification[]>([]);
  protected readonly count = signal(0);
  protected readonly unread = signal(0);
  protected readonly totalPages = signal(1);
  protected readonly pageIndex = signal(1);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected readonly hasMore = computed(() => this.pageIndex() < this.totalPages());
  protected readonly recipient = computed(() => ({ type: RECIPIENT_OF[this.owner()], id: this.accountId(), name: this.accountName() || 'هذا الحساب' }));

  private req: Subscription | null = null;

  constructor() {
    effect(
      () => {
        this.owner();
        this.accountId();
        untracked(() => this.reload());
      },
      { allowSignalWrites: true },
    );
  }

  protected reload(): void {
    this.items.set([]);
    this.fetch(1);
  }

  protected loadMore(): void {
    if (this.hasMore() && this.state() !== 'loading') this.fetch(this.pageIndex() + 1);
  }

  private fetch(page: number): void {
    this.req?.unsubscribe();
    this.state.set('loading');
    this.error.set(null);
    this.req = this.api
      .ofAccount(this.owner(), this.accountId(), { pageIndex: page, pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.items.update((list) => (page === 1 ? res.items : [...list, ...res.items]));
          this.count.set(res.count);
          this.unread.set(res.unreadCount);
          this.totalPages.set(res.totalPages);
          this.pageIndex.set(page);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.error.set(apiErrorToMessage(err, 'تعذّر تحميل إشعارات الحساب'));
          this.state.set('error');
        },
      });
  }
}
