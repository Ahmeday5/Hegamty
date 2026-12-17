import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Subscription, interval } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BACKEND_FEATURES } from '../../core/config/backend-features';
import { AuthService } from '../../core/auth/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { ApiError } from '../../core/models/api-response.model';
import { apiErrorToMessage } from '../../core/utils/api-error.util';
import { CountryScopeService } from '../countries/country-scope.service';
import { AdminNotificationDto, BroadcastDto, NotificationsApi, toAdminNotification, toBroadcast } from './notifications.api';
import { AdminNotification, Broadcast, NOTIFICATION_TYPE_META, NotificationType } from './notifications.models';
import { AdminAccountApi, AdminSettings } from '../admin-account/admin-account.api';

const POLL_MS = 60_000;
/** `dashboardChanged` bursts (several events per action) are folded into one refetch. */
const DASHBOARD_DEBOUNCE_MS = 1_500;
/** After the hub gives up reconnecting, try a fresh connection this often. */
const HUB_RETRY_MS = 30_000;
const LIST_SIZE = 15;

/**
 * The topbar bell: the latest admin notifications and the unread count for
 * the header's country scope.
 *
 * - Always polls `unread-count` every minute (cheap) and reloads the list
 *   when the count changes or the bell opens.
 * - With `BACKEND_FEATURES.realtimeNotifications`, also connects to the
 *   SignalR hub `/hubs/admin` and applies `notificationReceived` /
 *   `unreadCountChanged` as they arrive (polling stays as a safety net).
 */
@Injectable({ providedIn: 'root' })
export class AdminNotificationsStore {
  private readonly api = inject(NotificationsApi);
  private readonly auth = inject(AuthService);
  private readonly scope = inject(CountryScopeService);
  private readonly toast = inject(ToastService);
  private readonly account = inject(AdminAccountApi);
  /** The admin's own preferences (`/admin/account/settings`); `null` until loaded. */
  private readonly settings = signal<AdminSettings | null>(null);

  private readonly itemsSignal = signal<AdminNotification[]>([]);
  private readonly unreadSignal = signal(0);
  private readonly stateSignal = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly errorSignal = signal<string | null>(null);

  readonly items = this.itemsSignal.asReadonly();
  readonly unread = this.unreadSignal.asReadonly();
  readonly state = this.stateSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly hasUnreadInList = computed(() => this.itemsSignal().some((n) => !n.read));

  private readonly broadcastSignal = signal<Broadcast | null>(null);
  private readonly dashboardSignal = signal<{ countryId: string | null; at: number } | null>(null);
  private readonly liveSignal = signal(false);
  /** Last `broadcastStatusChanged` (Sending → Sent / Failed); pages patch their rows from it. */
  readonly broadcastUpdate = this.broadcastSignal.asReadonly();
  /** Debounced `dashboardChanged`: the dashboard refetches when this changes. */
  readonly dashboardChanged = this.dashboardSignal.asReadonly();
  /** Whether the realtime hub is connected right now. */
  readonly live = this.liveSignal.asReadonly();
  private dashboardTimer: ReturnType<typeof setTimeout> | null = null;
  private hubRetry: ReturnType<typeof setTimeout> | null = null;

  private poll: Subscription | null = null;
  private listReq: Subscription | null = null;
  private hub: { stop(): Promise<void> } | null = null;
  private started = false;

  private get countryId(): string | null {
    return this.scope.country()?.id ?? null;
  }

  /** Called once by the topbar; follows sign-in / sign-out and the country scope. */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    const ref = effect(
      () => {
        const signedIn = this.auth.isAuthenticated();
        this.scope.country();
        untracked(() => (signedIn ? this.connect() : this.disconnect()));
      },
      { allowSignalWrites: true, manualCleanup: true },
    );
    destroyRef.onDestroy(() => {
      ref.destroy();
      this.disconnect();
      this.started = false;
    });
  }

  /** Reloads the list (bell opened, or the count moved). */
  refresh(): void {
    this.listReq?.unsubscribe();
    if (!this.itemsSignal().length) this.stateSignal.set('loading');
    this.errorSignal.set(null);
    this.listReq = this.api.adminList({ pageIndex: 1, pageSize: LIST_SIZE }, { countryId: this.countryId }).subscribe({
      next: (page) => {
        this.itemsSignal.set(page.items);
        this.stateSignal.set('ready');
      },
      error: (err: ApiError) => {
        this.errorSignal.set(apiErrorToMessage(err, 'تعذّر تحميل الإشعارات'));
        this.stateSignal.set('error');
      },
    });
  }

  markRead(n: AdminNotification): void {
    if (n.read) return;
    this.patch(n.id, { read: true });
    this.unreadSignal.update((c) => Math.max(0, c - 1));
    this.api.markRead(n.id).subscribe({ error: () => this.syncCount() });
  }

  markAllRead(): void {
    const before = this.itemsSignal();
    this.itemsSignal.set(before.map((n) => ({ ...n, read: true })));
    this.unreadSignal.set(0);
    this.api.markAllRead(this.countryId).subscribe({
      error: (err: ApiError) => {
        this.itemsSignal.set(before);
        this.syncCount();
        this.toast.error(apiErrorToMessage(err, 'تعذّر تعليم الإشعارات كمقروءة'));
      },
    });
  }

  remove(n: AdminNotification): void {
    const before = this.itemsSignal();
    this.itemsSignal.set(before.filter((x) => x.id !== n.id));
    if (!n.read) this.unreadSignal.update((c) => Math.max(0, c - 1));
    this.api.remove(n.id).subscribe({
      error: (err: ApiError) => {
        this.itemsSignal.set(before);
        this.syncCount();
        this.toast.error(apiErrorToMessage(err, 'تعذّر حذف الإشعار'));
      },
    });
  }

  // ── internals ──

  /** Called by the settings page after a save. */
  applySettings(s: AdminSettings): void {
    this.settings.set(s);
  }

  private connect(): void {
    this.disconnect();
    if (!this.settings()) {
      this.account.settings().subscribe({
        next: (s) => {
          this.settings.set(s);
          this.scope.applyDefault(s.defaultCountryId);
        },
        error: () => undefined,
      });
    }
    this.syncCount(true);
    this.poll = interval(POLL_MS).subscribe(() => this.syncCount());
    if (BACKEND_FEATURES.realtimeNotifications) void this.connectHub();
  }

  private disconnect(): void {
    this.poll?.unsubscribe();
    this.poll = null;
    this.listReq?.unsubscribe();
    if (this.hubRetry) clearTimeout(this.hubRetry);
    this.hubRetry = null;
    const hub = this.hub;
    this.hub = null;
    this.liveSignal.set(false);
    void hub?.stop().catch(() => undefined);
  }

  /** Re-reads the count; reloads the list when it moved (or on `force`). */
  private syncCount(force = false): void {
    this.api.unreadCount(this.countryId).subscribe({
      next: (count) => {
        const changed = count !== this.unreadSignal();
        // Something new arrived between two polls (the hub path chimes on its own).
        if (!force && !this.hub && count > this.unreadSignal() && this.settings()?.soundEnabled !== false) this.beep();
        this.unreadSignal.set(count);
        if (changed || force) this.refresh();
      },
      // Silent: the bell keeps its last known state and retries on the next tick.
      error: () => undefined,
    });
  }

  /** Muted types still land in the list, but without a toast or sound. */
  private wants(type: NotificationType): boolean {
    return this.settings()?.notificationTypes[type] !== false;
  }

  /** Short two-tone chime (no asset needed); silently skipped where audio is blocked. */
  private beep(): void {
    try {
      const ctx = new AudioContext();
      const tone = (freq: number, at: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.3);
      };
      tone(880, 0);
      tone(1320, 0.15);
      setTimeout(() => void ctx.close(), 800);
    } catch {
      /* audio unavailable */
    }
  }

  private patch(id: string, change: Partial<AdminNotification>): void {
    this.itemsSignal.update((list) => list.map((n) => (n.id === id ? { ...n, ...change } : n)));
  }

  private async connectHub(): Promise<void> {
    try {
      const signalR = await import('@microsoft/signalr');
      const base = environment.apiUrl.replace(/\/api\/?$/, '');
      const connection = new signalR.HubConnectionBuilder()
        .withUrl(`${base}/hubs/admin`, { accessTokenFactory: () => this.auth.getAccessToken() ?? '' })
        .withAutomaticReconnect()
        .configureLogging(signalR.LogLevel.Warning)
        .build();

      connection.on('notificationReceived', (dto: AdminNotificationDto) => {
        const n = toAdminNotification(dto);
        const scoped = this.countryId;
        if (scoped && n.countryId && n.countryId !== scoped) return;
        this.itemsSignal.update((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, LIST_SIZE));
        if (!this.wants(n.type)) return;
        if (this.settings()?.soundEnabled !== false) this.beep();
        this.toast.info(n.body || NOTIFICATION_TYPE_META[n.type].label, { title: n.title || NOTIFICATION_TYPE_META[n.type].label });
      });
      // The hub's count covers every country — re-read it for the current scope.
      connection.on('unreadCountChanged', () => this.syncCount());
      connection.on('broadcastStatusChanged', (dto: BroadcastDto) => {
        const b = toBroadcast(dto);
        this.broadcastSignal.set(b);
        if (b.status === 'Failed') this.toast.error(`تعذّر إرسال الإشعار "${b.title || 'بدون عنوان'}"`, { title: 'فشل الإرسال' });
      });
      connection.on('dashboardChanged', (p: { countryId: number | null }) => {
        if (this.dashboardTimer) clearTimeout(this.dashboardTimer);
        this.dashboardTimer = setTimeout(() => {
          this.dashboardSignal.set({ countryId: p?.countryId ? String(p.countryId) : null, at: Date.now() });
        }, DASHBOARD_DEBOUNCE_MS);
      });
      // Missed events aren't replayed: re-read count + list from REST after a reconnect.
      connection.onreconnecting(() => this.liveSignal.set(false));
      connection.onreconnected(() => {
        this.liveSignal.set(true);
        this.syncCount(true);
      });
      // Automatic reconnect gave up (long outage): polling carries on, and a fresh connection is retried.
      connection.onclose(() => {
        if (this.hub !== connection) return;
        this.hub = null;
        this.liveSignal.set(false);
        this.scheduleHubRetry();
      });

      await connection.start();
      this.hub = connection;
      this.liveSignal.set(true);
      this.syncCount(true);
    } catch {
      // Hub unreachable: polling keeps the bell up to date; try again later.
      this.hub = null;
      this.liveSignal.set(false);
      this.scheduleHubRetry();
    }
  }

  private scheduleHubRetry(): void {
    if (this.hubRetry || !this.auth.isAuthenticated()) return;
    this.hubRetry = setTimeout(() => {
      this.hubRetry = null;
      if (this.auth.isAuthenticated() && !this.hub) void this.connectHub();
    }, HUB_RETRY_MS);
  }
}
