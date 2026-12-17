import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Subscription, catchError, forkJoin, interval, map, of } from 'rxjs';
import { AuthService } from '../../core/auth/services/auth.service';
import { BACKEND_FEATURES } from '../../core/config/backend-features';
import { CountryScopeService } from '../countries/country-scope.service';
import { AdminNotificationsStore } from '../notifications/admin-notifications.store';
import { SpecialistsApi } from '../specialists/specialists.api';
import { SupportApi } from '../support/support.api';

/** Safety-net refresh; events and actions refresh sooner. */
const REFRESH_MS = 120_000;
/** Bursts of triggers (several notifications at once) fold into one request pair. */
const DEBOUNCE_MS = 600;

/**
 * Work waiting for the admin, for the sidebar badges — scoped to the
 * header's country:
 * - open complaints / suggestions (`/admin/complaints/summary` → `open`),
 * - technicians waiting for review (`/admin/specialists/summary` → `pending`).
 *
 * Refreshes on start, every 2 minutes, whenever the unread-notifications
 * count moves (a new complaint or registration raises one), and when a page
 * that changes them calls `refresh()` (reply to a complaint, approve / reject).
 * Failures keep the last known numbers.
 */
@Injectable({ providedIn: 'root' })
export class AdminCountersStore {
  private readonly auth = inject(AuthService);
  private readonly scope = inject(CountryScopeService);
  private readonly bell = inject(AdminNotificationsStore);
  private readonly support = inject(SupportApi);
  private readonly specialists = inject(SpecialistsApi);

  private readonly openComplaintsSignal = signal(0);
  private readonly pendingSpecialistsSignal = signal(0);
  readonly openComplaints = this.openComplaintsSignal.asReadonly();
  readonly pendingSpecialists = this.pendingSpecialistsSignal.asReadonly();

  private started = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private poll: Subscription | null = null;
  private request: Subscription | null = null;

  /** Called once by the sidebar; follows sign-in, the country scope and new notifications. */
  start(destroyRef: DestroyRef): void {
    if (this.started) return;
    this.started = true;
    const ref = effect(
      () => {
        const signedIn = this.auth.isAuthenticated();
        this.scope.country();
        this.bell.unread();
        untracked(() => (signedIn ? this.refresh() : this.stop()));
      },
      { manualCleanup: true },
    );
    this.poll = interval(REFRESH_MS).subscribe(() => this.auth.isAuthenticated() && this.refresh());
    destroyRef.onDestroy(() => {
      ref.destroy();
      this.stop();
      this.poll?.unsubscribe();
      this.started = false;
    });
  }

  /** Re-reads both counters (debounced). */
  refresh(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(), DEBOUNCE_MS);
  }

  private load(): void {
    this.timer = null;
    const countryId = this.scope.country()?.id ?? null;
    this.request?.unsubscribe();
    this.request = forkJoin({
      complaints: BACKEND_FEATURES.complaintsSummary
        ? this.support.summary({ countryId, userType: null, type: null }).pipe(
            map((s) => s.open),
            catchError(() => of(null)),
          )
        : of(null),
      specialists: this.specialists.pendingCount(countryId).pipe(catchError(() => of(null))),
    }).subscribe(({ complaints, specialists }) => {
      if (complaints !== null) this.openComplaintsSignal.set(complaints);
      if (specialists !== null) this.pendingSpecialistsSignal.set(specialists);
    });
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.request?.unsubscribe();
    this.openComplaintsSignal.set(0);
    this.pendingSpecialistsSignal.set(0);
  }
}
