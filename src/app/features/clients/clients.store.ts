import { DestroyRef, Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Page, PageRequest } from '../../core/models/page.model';
import { PagedQuery } from '../../core/utils/paged-query';
import { CountsScope, countsScopeKey } from '../accounts/account-profile';
import { DeletedOnlyPages, fetchAccountsPage, onlyDeletedIf } from '../accounts/deleted-accounts';
import { ScopedCounts } from '../../core/utils/scoped-counts';
import { ClientsApi } from './clients.api';
import { Client, ClientCounts, ClientFilter, NO_CLIENT_FILTER } from './clients.models';

const locationOf = ({ countryId, governorateId, deletedOnly }: ClientFilter): CountsScope => ({ countryId, governorateId, deletedOnly });

/**
 * Customers list state: one page for the current filters plus the activity
 * totals (for the listed residence area) behind the KPIs and tabs. Ban /
 * unban patch the listed row with the returned record. Every filter is
 * applied by the server, except "deleted only" (see `deleted-accounts.ts`).
 */
@Injectable({ providedIn: 'root' })
export class ClientsStore {
  private readonly api = inject(ClientsApi);
  private readonly destroyRef = inject(DestroyRef);

  private readonly deletedPages = new DeletedOnlyPages<Client, ClientFilter>((f) => this.api.listAll(f));

  private readonly list = new PagedQuery<Client, ClientFilter>((f, p) => this.fetch(f, p), {
    initialFilter: NO_CLIENT_FILTER,
    errorMessage: 'تعذّر تحميل العملاء',
    destroyRef: this.destroyRef,
  });

  private readonly totals = new ScopedCounts<ClientCounts, CountsScope>((loc) => this.api.counts(loc), countsScopeKey, this.destroyRef);

  readonly items = this.list.items;
  readonly page = this.list.page;
  readonly status = this.list.status;
  readonly error = this.list.error;
  /** `null` while loading (or when the last refresh failed). */
  readonly counts = this.totals.value;

  /** Totals follow the listed residence area; they're fetched only when that changes (or after `expireCounts()`). */
  query(filter: ClientFilter, page: PageRequest): void {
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

  /** Every customer matching the listed filters (for export). */
  exportRows(): Observable<Client[]> {
    const filter = this.list.filter;
    return this.api.listAll(filter).pipe(map((rows) => onlyDeletedIf(filter.deletedOnly, rows)));
  }

  ban(c: Client): Observable<Client> {
    return this.api.ban(c.id).pipe(map((u) => this.apply({ ...(u ?? c), banned: true })));
  }

  unban(c: Client): Observable<Client> {
    return this.api.unban(c.id).pipe(map((u) => this.apply({ ...(u ?? c), banned: false })));
  }

  private fetch(filter: ClientFilter, page: PageRequest): Observable<Page<Client>> {
    return fetchAccountsPage(filter, page, (f, p) => this.api.list(f, p), this.deletedPages);
  }

  private apply(next: Client): Client {
    this.list.patch(next.id, () => next);
    this.refreshCounts();
    return next;
  }
}
