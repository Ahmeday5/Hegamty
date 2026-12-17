import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { BACKEND_FEATURES } from '../../../../core/config/backend-features';
import { AvatarComponent } from '../../../../shared/components/avatar/avatar.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { SelectOption } from '../../../../shared/components/select/select.model';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { PageMeta } from '../../../../core/models/page.model';
import { apiErrorToMessage, apiFieldErrors } from '../../../../core/utils/api-error.util';
import { CountryScopeService } from '../../../countries/country-scope.service';
import { SupportApi } from '../../support.api';
import { AdminCountersStore } from '../../../admin-counters/admin-counters.store';
import {
  COMPLAINT_STATUSES,
  COMPLAINT_STATUS_META,
  COMPLAINT_TYPE_META,
  COMPLAINT_USER_TYPE_META,
  Complaint,
  ComplaintFilter,
  ComplaintStatus,
  ComplaintSummary,
  ComplaintType,
  ComplaintUserType,
} from '../../support.models';

const PAGE_SIZES = [10, 20, 50] as const;
const REPLY_MAX = 1000;

/**
 * Complaints and suggestions sent from the apps, server-paged and filtered
 * by status, sender type and the header's country. Each row says whether it
 * is a complaint or a suggestion; opening one shows the full message and
 * lets the admin reply and move it along (open → in progress → resolved).
 */
@Component({
  selector: 'app-complaints-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FormsModule, SelectComponent, IconComponent, AvatarComponent, ModalComponent, PaginationComponent, ...FORMAT_PIPES],
  templateUrl: './complaints-list.component.html',
  styleUrl: './complaints-list.component.scss',
})
export class ComplaintsListComponent {
  /** `?open=` (e.g. from a notification) opens that message on arrival. */
  readonly openId = input<string | undefined>(undefined, { alias: 'open' });

  private readonly api = inject(SupportApi);
  private readonly scope = inject(CountryScopeService);
  private readonly counters = inject(AdminCountersStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly statuses = COMPLAINT_STATUSES;
  protected readonly statusMeta = COMPLAINT_STATUS_META;
  protected readonly typeMeta = COMPLAINT_TYPE_META;
  protected readonly userTypeOptions: SelectOption[] = (Object.keys(COMPLAINT_USER_TYPE_META) as ComplaintUserType[]).map((u) => ({
    value: u,
    label: COMPLAINT_USER_TYPE_META[u].label,
    leading: { type: 'icon', name: COMPLAINT_USER_TYPE_META[u].icon },
  }));
  protected readonly userTypeMeta = COMPLAINT_USER_TYPE_META;
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly replyMax = REPLY_MAX;
  protected readonly skeletonRows = Array.from({ length: 8 }, (_, i) => i);
  protected readonly features = BACKEND_FEATURES;
  protected readonly types = Object.keys(COMPLAINT_TYPE_META) as ComplaintType[];
  /** Data columns + actions. */
  protected readonly columns = BACKEND_FEATURES.complaintSender ? 8 : 7;

  // ── filters ──
  protected readonly status = signal<ComplaintStatus | null>(null);
  protected readonly userType = signal<ComplaintUserType | null>(null);
  protected readonly type = signal<ComplaintType | null>(null);
  protected readonly searchText = signal('');
  private readonly search = toSignal(toObservable(this.searchText).pipe(debounceTime(350), distinctUntilChanged()), { initialValue: '' });
  protected readonly fromDate = signal<string | null>(null);
  protected readonly toDate = signal<string | null>(null);
  protected readonly summary = signal<ComplaintSummary | null>(null);
  protected readonly hasExtraFilters = computed(() => !!(this.type() || this.searchText().trim() || this.fromDate() || this.toDate()));
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal<number>(PAGE_SIZES[1]);

  // ── list state ──
  protected readonly items = signal<Complaint[]>([]);
  protected readonly pageMeta = signal<PageMeta>({ pageIndex: 1, pageSize: PAGE_SIZES[1], count: 0, totalPages: 1 });
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal<string | null>(null);
  protected readonly firstLoad = computed(() => this.state() === 'loading' && !this.items().length);
  protected readonly countryLabel = this.scope.label;

  /** Complaints vs suggestions on the page shown (the API has no type filter or totals). */
  protected readonly pageTypeCounts = computed(() => {
    const items = this.items();
    const complaints = items.filter((c) => c.type === 'complaint').length;
    return { complaints, suggestions: items.length - complaints };
  });

  // ── detail / reply ──
  protected readonly selected = signal<Complaint | null>(null);
  protected readonly replyStatus = signal<ComplaintStatus>('open');
  protected readonly replyText = signal('');
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  /** Backend `errors` (e.g. `reply`: "اكتب ردًا قبل إغلاق الشكوى"), shown under their fields. */
  protected readonly fieldErrors = signal<Record<string, string>>({});
  protected readonly dirty = computed(() => {
    const c = this.selected();
    return !!c && (c.status !== this.replyStatus() || c.adminReply !== this.replyText().trim());
  });

  private request: Subscription | null = null;

  constructor() {
    effect(
      () => {
        const filter = this.filter();
        const page = { pageIndex: this.pageIndex(), pageSize: this.pageSize() };
        untracked(() => this.fetch(filter, page));
      },
      { allowSignalWrites: true },
    );
    // Totals follow everything but the status (they *are* the per-status counts).
    effect(
      () => {
        if (!BACKEND_FEATURES.complaintsSummary) return;
        const { countryId, userType, type } = this.filter();
        untracked(() => this.loadSummary({ countryId, userType, type }));
      },
      { allowSignalWrites: true },
    );
    effect(
      () => {
        const id = this.openId();
        if (id && /^\d+$/.test(id)) untracked(() => this.openById(id));
      },
      { allowSignalWrites: true },
    );
    // Any new filter starts from the first page.
    effect(
      () => {
        this.type();
        this.search();
        this.fromDate();
        this.toDate();
        untracked(() => this.pageIndex.set(1));
      },
      { allowSignalWrites: true },
    );
    // A new country scope starts from the first page.
    effect(
      () => {
        this.scope.country();
        untracked(() => this.pageIndex.set(1));
      },
      { allowSignalWrites: true },
    );
  }

  private readonly filter = computed<ComplaintFilter>(() => ({
    status: this.status(),
    userType: this.userType(),
    countryId: this.scope.country()?.id ?? null,
    type: this.type(),
    search: this.search() || null,
    fromDate: this.fromDate(),
    toDate: this.toDate(),
  }));

  protected clearExtraFilters(): void {
    this.type.set(null);
    this.searchText.set('');
    this.fromDate.set(null);
    this.toDate.set(null);
  }

  protected setStatus(s: ComplaintStatus | null): void {
    this.status.set(s);
    this.pageIndex.set(1);
  }

  protected setUserType(value: string | number | null): void {
    this.userType.set((value || null) as ComplaintUserType | null);
    this.pageIndex.set(1);
  }

  protected changePageSize(size: number): void {
    this.pageSize.set(size);
    this.pageIndex.set(1);
  }

  protected reload(): void {
    // Re-trigger with the same filters.
    const f = this.filter();
    this.fetch(f, { pageIndex: this.pageIndex(), pageSize: this.pageSize() });
    if (BACKEND_FEATURES.complaintsSummary) this.loadSummary(f);
  }

  private loadSummary(f: Pick<ComplaintFilter, 'countryId' | 'userType' | 'type'>): void {
    this.api
      .summary(f)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (s) => this.summary.set(s), error: () => this.summary.set(null) });
  }

  private openById(id: string): void {
    const listed = this.items().find((c) => c.id === id);
    if (listed) return this.open(listed);
    this.api
      .complaint(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (c) => this.open(c),
        error: (err: ApiError) => this.toast.error(apiErrorToMessage(err, `تعذّر فتح الرسالة #${id}`)),
      });
  }

  protected open(c: Complaint): void {
    this.selected.set(c);
    this.replyStatus.set(c.status);
    this.replyText.set(c.adminReply);
    this.saveError.set(null);
    this.fieldErrors.set({});
  }

  protected close(): void {
    if (!this.saving()) this.selected.set(null);
  }

  protected save(): void {
    const c = this.selected();
    if (!c || this.saving() || !this.dirty()) return;
    const body = { status: this.replyStatus(), reply: this.replyText().slice(0, REPLY_MAX) };
    this.saving.set(true);
    this.saveError.set(null);
    this.fieldErrors.set({});
    this.api
      .updateComplaint(c.id, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          const next: Complaint = updated ?? {
            ...c,
            status: body.status,
            adminReply: body.reply.trim(),
            repliedAt: body.reply.trim() && body.reply.trim() !== c.adminReply ? new Date().toISOString() : c.repliedAt,
          };
          this.items.update((list) => list.map((x) => (x.id === c.id ? next : x)));
          this.saving.set(false);
          this.selected.set(null);
          this.toast.success(`تم تحديث ${this.typeMeta[next.type].label} #${next.id}`);
          if (next.status !== c.status) this.counters.refresh();
          // The row may no longer match the status tab; the totals moved.
          if ((this.status() && this.status() !== next.status) || BACKEND_FEATURES.complaintsSummary) this.reload();
        },
        error: (err: ApiError) => {
          this.saving.set(false);
          const fields = apiFieldErrors(err);
          this.fieldErrors.set(fields);
          // A message that only repeats the field error isn't shown twice.
          const message = apiErrorToMessage(err, 'تعذّر حفظ الرد', { withFields: false });
          this.saveError.set(Object.values(fields).includes(message) ? null : message);
        },
      });
  }

  private fetch(filter: ComplaintFilter, page: { pageIndex: number; pageSize: number }): void {
    this.request?.unsubscribe();
    this.state.set('loading');
    this.loadError.set(null);
    this.request = this.api
      .complaints(filter, page)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.items.set(res.items);
          this.pageMeta.set(res.page);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.items.set([]);
          this.loadError.set(apiErrorToMessage(err, 'تعذّر تحميل الشكاوى والاقتراحات'));
          this.state.set('error');
        },
      });
  }
}
