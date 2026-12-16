import { DestroyRef, Injectable, Signal, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { ApiError } from '../../core/models/api-response.model';
import { LoadStatus } from '../../core/models/load-status.model';
import { DashboardApi } from './dashboard.api';
import { DashboardQuery, DashboardSnapshot } from './dashboard.models';

type Outcome = { ok: true; query: DashboardQuery; snapshot: DashboardSnapshot } | { ok: false; message: string };

const sameQuery = (a: DashboardQuery | null, b: DashboardQuery | null) =>
  !!a && !!b && a.countryId === b.countryId && a.referenceDate === b.referenceDate;

/**
 * Overview state, provided by the dashboard page (one instance per visit).
 *
 * A new query cancels the one in flight. The last snapshot stays on screen
 * while the next one loads (and when it fails), so switching country or day
 * never blanks the page; `query` tells which filters that snapshot is for.
 */
@Injectable()
export class DashboardStore {
  private readonly api = inject(DashboardApi);

  private readonly current = signal<{ query: DashboardQuery; snapshot: DashboardSnapshot } | null>(null);
  private readonly loadStatus = signal<LoadStatus>('idle');
  private readonly loadError = signal<string | null>(null);
  private readonly requests = new Subject<DashboardQuery>();
  private requested: DashboardQuery | null = null;

  readonly snapshot: Signal<DashboardSnapshot | null> = computed(() => this.current()?.snapshot ?? null);
  /** Filters of the snapshot on screen (not of the request in flight). */
  readonly query: Signal<DashboardQuery | null> = computed(() => this.current()?.query ?? null);
  readonly status: Signal<LoadStatus> = this.loadStatus.asReadonly();
  readonly error: Signal<string | null> = this.loadError.asReadonly();
  /** Nothing to show yet (`idle` counts: the first request is about to start). */
  readonly initialLoading = computed(() => !this.current() && (this.loadStatus() === 'loading' || this.loadStatus() === 'idle'));
  /** A newer snapshot is loading over the one on screen. */
  readonly refreshing = computed(() => this.loadStatus() === 'loading' && !!this.current());

  constructor() {
    this.requests
      .pipe(
        switchMap((query): Observable<Outcome> =>
          this.api.snapshot(query).pipe(
            map((snapshot): Outcome => ({ ok: true, query, snapshot })),
            catchError((err: ApiError) => of<Outcome>({ ok: false, message: err?.message || 'تعذّر تحميل بيانات لوحة التحكم' })),
          ),
        ),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((out) => {
        if (out.ok) this.current.set({ query: out.query, snapshot: out.snapshot });
        this.loadError.set(out.ok ? null : out.message);
        this.loadStatus.set(out.ok ? 'ready' : 'error');
      });
  }

  /** No-op when these filters are already loaded or loading. */
  load(query: DashboardQuery): void {
    if (sameQuery(query, this.requested) && this.loadStatus() !== 'error') return;
    this.fetch(query);
  }

  reload(): void {
    if (this.requested) this.fetch(this.requested);
  }

  private fetch(query: DashboardQuery): void {
    this.requested = query;
    this.loadStatus.set('loading');
    this.loadError.set(null);
    this.requests.next(query);
  }
}
