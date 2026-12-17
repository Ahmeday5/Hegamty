import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { PageMeta } from '../../../../core/models/page.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { CountryScopeService } from '../../../countries/country-scope.service';
import { AdminNotificationsStore } from '../../admin-notifications.store';
import { NotificationsApi } from '../../notifications.api';
import {
  AUDIENCE_META,
  AdminNotification,
  BROADCAST_STATUS_META,
  Broadcast,
  NOTIFICATION_TYPE_META,
  RECIPIENT_META,
  entityLink,
} from '../../notifications.models';
import { SendNotificationDialogComponent } from '../../components/send-notification-dialog/send-notification-dialog.component';

type Tab = 'inbox' | 'sent';
const PAGE_SIZES = [10, 20, 50] as const;
const EMPTY_PAGE: PageMeta = { pageIndex: 1, pageSize: PAGE_SIZES[1], count: 0, totalPages: 1 };

/**
 * Notifications center:
 * - **inbox** — everything the backend raised for the dashboard
 *   (`/admin/notifications`), filterable to unread, with read / delete.
 * - **sent** — messages the admins sent to app users
 *   (`/admin/notifications/broadcasts`) with delivery status and reads.
 * Both follow the header's country scope. `?send=1` opens the composer.
 */
@Component({
  selector: 'app-notifications-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, PaginationComponent, SendNotificationDialogComponent, ...FORMAT_PIPES],
  templateUrl: './notifications-page.component.html',
  styleUrl: './notifications-page.component.scss',
})
export class NotificationsPageComponent {
  /** `?send=1` opens the composer on arrival. */
  readonly send = input<string>();
  /** `?tab=sent` */
  readonly tab = input<string>();

  private readonly api = inject(NotificationsApi);
  private readonly bell = inject(AdminNotificationsStore);
  private readonly scope = inject(CountryScopeService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly typeMeta = NOTIFICATION_TYPE_META;
  protected readonly audienceMeta = AUDIENCE_META;
  protected readonly recipientMeta = RECIPIENT_META;
  protected readonly statusMeta = BROADCAST_STATUS_META;
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly countryLabel = this.scope.label;
  protected readonly unreadTotal = this.bell.unread;

  protected readonly active = signal<Tab>('inbox');
  protected readonly composing = signal(false);
  protected readonly unreadOnly = signal(false);

  protected readonly inbox = signal<AdminNotification[]>([]);
  protected readonly inboxPage = signal<PageMeta>(EMPTY_PAGE);
  protected readonly sent = signal<Broadcast[]>([]);
  protected readonly sentPage = signal<PageMeta>(EMPTY_PAGE);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal<string | null>(null);

  private req: Subscription | null = null;

  constructor() {
    effect(
      () => {
        if (this.send() === '1') untracked(() => this.composing.set(true));
        if (this.tab() === 'sent') untracked(() => this.active.set('sent'));
      },
      { allowSignalWrites: true },
    );
    // `broadcastStatusChanged`: patch the row in place (Queued → Sending → Sent/Failed, no refresh);
    // a broadcast not on this page yet (just sent) brings the first page back.
    effect(
      () => {
        const b = this.bell.broadcastUpdate();
        if (!b) return;
        untracked(() => {
          if (this.sent().some((x) => x.id === b.id)) this.sent.update((list) => list.map((x) => (x.id === b.id ? b : x)));
          else if (this.active() === 'sent' && this.sentPage().pageIndex === 1) this.load('sent', 1);
        });
      },
      { allowSignalWrites: true },
    );
    effect(
      () => {
        this.scope.country();
        const tab = this.active();
        this.unreadOnly();
        untracked(() => this.load(tab, 1));
      },
      { allowSignalWrites: true },
    );
  }

  protected select(tab: Tab): void {
    this.active.set(tab);
    void this.router.navigate([], { queryParams: { tab: tab === 'inbox' ? null : tab, send: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected load(tab: Tab, pageIndex: number, pageSize = (tab === 'inbox' ? this.inboxPage() : this.sentPage()).pageSize): void {
    this.req?.unsubscribe();
    this.state.set('loading');
    this.error.set(null);
    const countryId = this.scope.country()?.id ?? null;
    const page = { pageIndex, pageSize };
    const fail = (err: ApiError) => {
      this.error.set(apiErrorToMessage(err, tab === 'inbox' ? 'تعذّر تحميل الإشعارات' : 'تعذّر تحميل الرسائل المرسلة'));
      this.state.set('error');
    };
    this.req =
      tab === 'inbox'
        ? this.api
            .adminList(page, { countryId, unreadOnly: this.unreadOnly() })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (res) => {
                this.inbox.set(res.items);
                this.inboxPage.set(res.page);
                this.state.set('ready');
              },
              error: fail,
            })
        : this.api
            .broadcasts(page, countryId)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (res) => {
                this.sent.set(res.items);
                this.sentPage.set(res.page);
                this.state.set('ready');
              },
              error: fail,
            });
  }

  protected reload(): void {
    const page = this.active() === 'inbox' ? this.inboxPage() : this.sentPage();
    this.load(this.active(), page.pageIndex, page.pageSize);
  }

  protected open(n: AdminNotification): void {
    this.markRead(n);
    const link = entityLink(n.entityType, n.entityId);
    if (link) void this.router.navigate(link.path, { queryParams: link.query });
  }

  protected markRead(n: AdminNotification): void {
    if (n.read) return;
    this.inbox.update((list) => list.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    this.bell.markRead(n);
  }

  protected markAllRead(): void {
    this.inbox.update((list) => list.map((x) => ({ ...x, read: true })));
    this.bell.markAllRead();
  }

  protected remove(n: AdminNotification, event: Event): void {
    event.stopPropagation();
    const before = this.inbox();
    this.inbox.set(before.filter((x) => x.id !== n.id));
    this.api
      .remove(n.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.bell.refresh(),
        error: (err: ApiError) => {
          this.inbox.set(before);
          this.toast.error(apiErrorToMessage(err, 'تعذّر حذف الإشعار'));
        },
      });
  }

  protected readShare(b: Broadcast): number {
    return b.recipientsCount ? Math.round((b.readCount / b.recipientsCount) * 100) : 0;
  }

  protected audienceLabel(b: Broadcast): string {
    if (b.audience === 'Users') return b.recipientType ? `${RECIPIENT_META[b.recipientType].label} محددون` : 'مستخدمون محددون';
    return AUDIENCE_META[b.audience].label;
  }

  protected onSent(): void {
    if (this.active() === 'sent') this.load('sent', 1);
    else this.select('sent');
  }
}
