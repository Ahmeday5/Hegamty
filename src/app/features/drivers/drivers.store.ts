import { DestroyRef, Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { PageRequest } from '../../core/models/page.model';
import { PagedQuery } from '../../core/utils/paged-query';
import { ScopedCounts } from '../../core/utils/scoped-counts';
import { CountsScope, countsScopeKey } from '../accounts/account-profile';
import { DeletedOnlyPages, fetchAccountsPage, onlyDeletedIf } from '../accounts/deleted-accounts';
import { DriversApi } from './drivers.api';
import { Driver, DriverCounts, DriverFilter, NO_DRIVER_FILTER } from './drivers.models';

const locationOf = ({ countryId, governorateId, deletedOnly }: DriverFilter): CountsScope => ({ countryId, governorateId, deletedOnly });

/**
 * Drivers list state: one server page for the current filters plus the
 * totals (for the listed work area) behind the KPIs and tabs. Ban / unban patch the listed row
 * with their known outcome (the API answers `data: null`) and return the
 * updated record, so the detail page can apply it too.
 */
@Injectable({ providedIn: 'root' })
export class DriversStore {
  private readonly api = inject(DriversApi);
  private readonly destroyRef = inject(DestroyRef);

  private readonly deletedPages = new DeletedOnlyPages<Driver, DriverFilter>((f) => this.api.listAll(f));

  private readonly list = new PagedQuery<Driver, DriverFilter>((f, p) => fetchAccountsPage(f, p, (ff, pp) => this.api.list(ff, pp), this.deletedPages), {
    initialFilter: NO_DRIVER_FILTER,
    errorMessage: 'تعذّر تحميل السائقين',
    destroyRef: this.destroyRef,
  });

  private readonly totals = new ScopedCounts<DriverCounts, CountsScope>((loc) => this.api.counts(loc), countsScopeKey, this.destroyRef);

  readonly items = this.list.items;
  readonly page = this.list.page;
  readonly status = this.list.status;
  readonly error = this.list.error;
  /** `null` while loading (or when the last refresh failed). */
  readonly counts = this.totals.value;

  query(filter: DriverFilter, page: PageRequest): void {
    this.list.query(filter, page);
    this.totals.ensure(locationOf(filter));
  }

  reload(): void {
    this.deletedPages.invalidate();
    this.list.reload();
    this.totals.refresh(locationOf(this.list.filter));
  }

  /** Call when the list page opens, so the next query brings fresh totals. */
  expireCounts(): void {
    this.totals.expire();
  }

  /** Every driver matching the listed filters (for export). */
  exportRows(): Observable<Driver[]> {
    const filter = this.list.filter;
    return this.api.listAll(filter).pipe(map((rows) => onlyDeletedIf(filter.deletedOnly, rows)));
  }

  ban(d: Driver): Observable<Driver> {
    return this.api.ban(d.id).pipe(map((u) => this.apply({ ...(u ?? d), banned: true })));
  }

  unban(d: Driver): Observable<Driver> {
    return this.api.unban(d.id).pipe(map((u) => this.apply({ ...(u ?? d), banned: false })));
  }

  /** The row stays on the page (even if it no longer matches the ban filter); the totals move. */
  private apply(next: Driver): Driver {
    this.list.patch(next.id, () => next);
    this.totals.refresh(locationOf(this.list.filter));
    return next;
  }
}
