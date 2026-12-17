import { Observable, forkJoin, map } from 'rxjs';
import { BACKEND_FEATURES } from '../../core/config/backend-features';
import { Page, PageRequest } from '../../core/models/page.model';
import { LocallyFilteredPages } from '../../core/utils/locally-filtered-pages';

/**
 * The "deleted accounts only" view of the clients / technicians / drivers lists.
 *
 * The API offers `IncludeDeleted=true` (everyone *plus* the deleted) but no
 * deleted-only filter yet. Until it does (`BACKEND_FEATURES.accountsDeletedOnlyFilter`,
 * param `OnlyDeleted=true`):
 * - the list drains every match with `IncludeDeleted` and keeps the deleted
 *   ones in the browser (`DeletedOnlyPages`), paging locally;
 * - totals are `summary(IncludeDeleted) − summary()`, field by field.
 * Once the flag is on, both go straight to the server and the local paths go quiet.
 */

/** Whether the server applies the deleted-only filter itself. */
export const deletedOnlyOnServer = (): boolean => BACKEND_FEATURES.accountsDeletedOnlyFilter;

/** Query params for a list request. */
export function deletedListParams(deletedOnly: boolean): Record<string, unknown> {
  if (!deletedOnly) return {};
  return deletedOnlyOnServer() ? { OnlyDeleted: true } : { IncludeDeleted: true };
}

/**
 * Totals for the deleted-only view from a loader taking extra query params.
 * Non-numeric fields are left as the "with deleted" values.
 */
export function deletedAwareCounts<C extends object>(deletedOnly: boolean, load: (params: Record<string, unknown>) => Observable<C>): Observable<C> {
  if (!deletedOnly) return load({});
  if (deletedOnlyOnServer()) return load({ OnlyDeleted: true });
  return forkJoin({ withDeleted: load({ IncludeDeleted: true }), live: load({}) }).pipe(
    map(({ withDeleted, live }) => {
      const out = { ...withDeleted } as Record<string, unknown>;
      for (const [k, v] of Object.entries(withDeleted)) {
        const liveValue = (live as Record<string, unknown>)[k];
        if (typeof v === 'number' && typeof liveValue === 'number') out[k] = Math.max(0, v - liveValue);
      }
      return out as C;
    }),
  );
}

/** Browser-side deleted-only paging (see the file comment). Invalidate after any change to the rows. */
export class DeletedOnlyPages<T extends { deleted: boolean }, F> {
  private readonly pages: LocallyFilteredPages<T, F>;

  constructor(drainAll: (filter: F) => Observable<T[]>) {
    this.pages = new LocallyFilteredPages(drainAll);
  }

  page(filter: F, page: PageRequest): Observable<Page<T>> {
    return this.pages.page(filter, page, (r) => r.deleted);
  }

  invalidate(): void {
    this.pages.invalidate();
  }
}

/** Picks the server page or the local deleted-only page for a list request. */
export function fetchAccountsPage<T extends { deleted: boolean }, F extends { deletedOnly: boolean }>(
  filter: F,
  page: PageRequest,
  server: (filter: F, page: PageRequest) => Observable<Page<T>>,
  local: DeletedOnlyPages<T, F>,
): Observable<Page<T>> {
  return filter.deletedOnly && !deletedOnlyOnServer() ? local.page(filter, page) : server(filter, page);
}

/** Export rows: in deleted-only mode the drained "with deleted" list is narrowed to the deleted. */
export function onlyDeletedIf<T extends { deleted: boolean }>(deletedOnly: boolean, rows: T[]): T[] {
  return deletedOnly && !deletedOnlyOnServer() ? rows.filter((r) => r.deleted) : rows;
}
