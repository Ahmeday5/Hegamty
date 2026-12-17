import { DestroyRef, Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Page, PageRequest } from '../../core/models/page.model';
import { PagedQuery } from '../../core/utils/paged-query';
import { CountsScope, countsScopeKey } from '../accounts/account-profile';
import { DeletedOnlyPages, fetchAccountsPage, onlyDeletedIf } from '../accounts/deleted-accounts';
import { ScopedCounts } from '../../core/utils/scoped-counts';
import { SpecialistsApi } from './specialists.api';
import { AdminCountersStore } from '../admin-counters/admin-counters.store';
import { NO_SPECIALIST_FILTER, Specialist, SpecialistCounts, SpecialistFilter, SpecialistStatus } from './specialists.models';

const locationOf = ({ countryId, governorateId, deletedOnly }: SpecialistFilter): CountsScope => ({ countryId, governorateId, deletedOnly });

/**
 * Technicians list state: one server page for the current filters plus the
 * per-status totals (for the listed work area) behind the KPIs and tabs.
 * Actions patch the listed row with their known outcome (the API answers
 * `data: null`) and return the updated record, so a detail page can apply it too.
 *
 * Every filter is applied by the server, except "deleted only" (see `deleted-accounts.ts`).
 */
@Injectable({ providedIn: 'root' })
export class SpecialistsStore {
  private readonly api = inject(SpecialistsApi);
  private readonly counters = inject(AdminCountersStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly deletedPages = new DeletedOnlyPages<Specialist, SpecialistFilter>((f) => this.api.listAll(f));

  private readonly list = new PagedQuery<Specialist, SpecialistFilter>((f, p) => this.fetch(f, p), {
    initialFilter: NO_SPECIALIST_FILTER,
    errorMessage: 'تعذّر تحميل الفنيين',
    destroyRef: this.destroyRef,
  });

  private readonly totals = new ScopedCounts<SpecialistCounts, CountsScope>((loc) => this.api.counts(loc), countsScopeKey, this.destroyRef);

  readonly items = this.list.items;
  readonly page = this.list.page;
  readonly status = this.list.status;
  readonly error = this.list.error;
  /** `null` while loading (or when the last refresh failed). */
  readonly counts = this.totals.value;

  /** Totals follow the listed work area; they're fetched only when that changes (or after `expireCounts()`). */
  query(filter: SpecialistFilter, page: PageRequest): void {
    this.list.query(filter, page);
    this.totals.ensure(locationOf(filter));
  }

  reload(): void {
    this.deletedPages.invalidate();
    this.list.reload();
    this.refreshCounts();
  }

  refreshCounts(): void {
    this.totals.refresh(locationOf(this.list.filter));
  }

  /** Call when the list page opens, so the next query brings fresh totals. */
  expireCounts(): void {
    this.totals.expire();
  }

  /** Every technician matching the listed filters (for export). */
  exportRows(): Observable<Specialist[]> {
    const filter = this.list.filter;
    return this.api.listAll(filter).pipe(map((rows) => onlyDeletedIf(filter.deletedOnly, rows)));
  }

  approve(s: Specialist): Observable<Specialist> {
    return this.api.approve(s.id).pipe(map((u) => this.setStatus(u ?? s, 'approved')));
  }

  reject(s: Specialist): Observable<Specialist> {
    return this.api.reject(s.id).pipe(map((u) => this.setStatus(u ?? s, 'rejected')));
  }

  ban(s: Specialist): Observable<Specialist> {
    return this.api.ban(s.id).pipe(map((u) => this.applyBan(u ?? s, true)));
  }

  unban(s: Specialist): Observable<Specialist> {
    return this.api.unban(s.id).pipe(map((u) => this.applyBan(u ?? s, false)));
  }

  private fetch(filter: SpecialistFilter, page: PageRequest): Observable<Page<Specialist>> {
    return fetchAccountsPage(filter, page, (f, p) => this.api.list(f, p), this.deletedPages);
  }

  private applyBan(s: Specialist, banned: boolean): Specialist {
    const next = this.apply({ ...s, banned });
    this.refreshCounts();
    return next;
  }

  private setStatus(s: Specialist, status: SpecialistStatus): Specialist {
    const next = this.apply({ ...s, status });
    this.refreshCounts();
    // Approving / rejecting changes the "waiting for review" badge.
    this.counters.refresh();
    return next;
  }

  private apply(next: Specialist): Specialist {
    this.list.patch(next.id, () => next);
    return next;
  }
}
