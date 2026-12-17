import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/services/auth.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { AvatarComponent } from '../../shared/components/avatar/avatar.component';
import { KpiCardComponent } from '../../shared/components/kpi-card/kpi-card.component';
import { AreaChartComponent, ChartSeries } from '../../shared/components/charts/area-chart.component';
import { DonutChartComponent, DonutSegment } from '../../shared/components/charts/donut-chart.component';
import { BarChartComponent } from '../../shared/components/charts/bar-chart.component';
import { CountUpDirective } from '../../shared/directives/count-up.directive';
import { FORMAT_PIPES } from '../../shared/pipes/format.pipes';
import { APP_LOCALE, formatLongDate } from '../../shared/utils/format.util';
import { foldText } from '../../shared/utils/text-normalize.util';
import { BOOKING_STATUSES, BOOKING_STATUS_META } from '../bookings/bookings.models';
import { BookingRefComponent } from '../bookings/components/booking-ref/booking-ref.component';
import { CountriesStore } from '../countries/countries.store';
import { CountryScopeService } from '../countries/country-scope.service';
import { CountryFlagComponent } from '../countries/country-flag.component';
import { countDivisions, divisionFor } from '../countries/country-registry';
import { DashboardStore } from './dashboard.store';
import { AdminNotificationsStore } from '../notifications/admin-notifications.store';
import { DashboardQuery, DailyCount } from './dashboard.models';
import { DATE_PARAM, PERIODS, Period, SERIES_COLORS, SHARE_COLORS } from './dashboard.data';
import { dayKeyToDate, parseDayKey, todayKey } from './reference-day';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
/** Same convention as the server: an empty previous window counts as +100%. */
const pct = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : cur ? 100 : 0);

/** Trend days are UTC midnights — format them in UTC so no timezone shifts the label a day. */
const dayLabel = new Intl.DateTimeFormat(APP_LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const labelsOf = (days: readonly DailyCount[]) => days.map((d) => dayLabel.format(new Date(d.date)));

/**
 * Operations overview from `GET /admin/dashboard`, scoped by the topbar
 * country switcher and an optional day picked in the banner (unset by
 * default; kept in `?date=` so a view can be shared). Bookings are shown as
 * volume — their price is paid to the
 * technician directly; the platform's revenue is package subscriptions.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DashboardStore],
  imports: [
    RouterLink,
    IconComponent,
    AvatarComponent,
    KpiCardComponent,
    AreaChartComponent,
    DonutChartComponent,
    BarChartComponent,
    CountUpDirective,
    CountryFlagComponent,
    BookingRefComponent,
    ...FORMAT_PIPES,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly countries = inject(CountriesStore);
  protected readonly store = inject(DashboardStore);
  /** Realtime events (`dashboardChanged`). */
  private readonly live = inject(AdminNotificationsStore);
  protected readonly scope = inject(CountryScopeService);

  protected readonly user = this.auth.currentUser;
  protected readonly greeting = new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير';
  protected readonly periods = PERIODS;
  protected readonly period = signal<Period>('month');
  protected readonly statusMeta = BOOKING_STATUS_META;

  /** Optional day filter, unset by default; `null` = the server's default day. */
  protected readonly referenceDate = signal<string | null>(parseDayKey(this.route.snapshot.queryParamMap.get(DATE_PARAM)));

  private readonly query = computed<DashboardQuery>(() => ({
    countryId: this.scope.isAll() ? null : this.scope.selected(),
    referenceDate: this.referenceDate(),
  }));

  protected readonly data = this.store.snapshot;

  /** Filters of the snapshot on screen — they lag the controls while the next one loads. */
  protected readonly shownCountry = computed(() => this.countries.byId(this.store.query()?.countryId) ?? null);
  protected readonly shownAll = computed(() => !this.store.query()?.countryId);

  protected readonly dayTitle = computed(() => {
    const day = this.store.query()?.referenceDate ?? null;
    return formatLongDate(day ? dayKeyToDate(day) : new Date());
  });
  protected readonly isToday = computed(() => {
    const day = this.store.query()?.referenceDate;
    return !day || day === todayKey();
  });

  constructor() {
    effect(() => {
      const query = this.query();
      untracked(() => this.store.load(query));
    });
    // Realtime `dashboardChanged` (debounced by the store): refetch. Any country's
    // change matters — `countryPerformance` always lists every country.
    effect(() => {
      if (this.live.dashboardChanged()) untracked(() => this.store.reload());
    });
  }

  // ── Filters ──

  protected setReferenceDate(value: string): void {
    const next = parseDayKey(value);
    if (next === this.referenceDate()) return;
    this.referenceDate.set(next);
    this.syncUrl();
  }

  protected clearDate(): void {
    this.setReferenceDate('');
  }

  /** Mirrors the day in the URL (`?date=…`) so a filtered view can be shared or bookmarked. */
  private syncUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [DATE_PARAM]: this.referenceDate() },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected reload(): void {
    this.store.reload();
  }

  // ── Hero ──

  protected readonly hero = computed(() => {
    const d = this.data();
    if (!d) return null;
    const s = d.summary;
    return {
      todayBookings: s.todayBookings,
      todayConfirmed: s.todayConfirmedBookings,
      subscribed: s.subscribedSpecialists,
      approved: s.approvedSpecialists,
      subscribedShare: s.approvedSpecialists ? Math.round((s.subscribedSpecialists / s.approvedSpecialists) * 100) : 0,
      activeDrivers: d.drivers.activeDrivers,
    };
  });

  // ── KPIs ──

  protected readonly kpis = computed(() => {
    const d = this.data();
    if (!d) return null;
    return { ...d.summary, bookingsSpark: d.bookingTrend.current.map((x) => x.count) };
  });

  // ── Bookings volume ──

  protected readonly volume = computed(() => {
    const trend = this.data()?.bookingTrend;
    if (!trend) return null;

    if (this.period() === 'week') {
      // Both weeks come from the 30-day series: its last 7 days vs the 7 before.
      const current = trend.current.slice(-7);
      const previous = trend.current.slice(-14, -7);
      const values = current.map((x) => x.count);
      const prevValues = previous.map((x) => x.count);
      return {
        labels: labelsOf(current),
        series: [
          { name: 'آخر 7 أيام', color: SERIES_COLORS.current, values },
          { name: 'الأسبوع السابق', color: SERIES_COLORS.previous, values: prevValues },
        ] as ChartSeries[],
        total: sum(values),
        delta: pct(sum(values), sum(prevValues)),
      };
    }

    return {
      labels: labelsOf(trend.current),
      series: [
        { name: 'آخر 30 يومًا', color: SERIES_COLORS.current, values: trend.current.map((x) => x.count) },
        { name: 'الـ 30 يومًا السابقة', color: SERIES_COLORS.previous, values: trend.previous.map((x) => x.count) },
      ] as ChartSeries[],
      total: trend.total,
      delta: trend.trend,
    };
  });

  protected readonly statusTotal = computed(() => this.data()?.bookingStatus.total ?? 0);
  protected readonly drivers = computed(() => this.data()?.drivers ?? { activeDrivers: 0, sessions30Days: 0 });

  protected readonly statusSegments = computed<DonutSegment[]>(() => {
    const breakdown = this.data()?.bookingStatus;
    if (!breakdown) return [];
    return BOOKING_STATUSES.map((s) => ({
      label: BOOKING_STATUS_META[s].plural,
      value: breakdown[s],
      color: BOOKING_STATUS_META[s].color,
    }));
  });

  // ── Countries ──

  protected readonly countryRows = computed(() => {
    const rows = this.data()?.countries ?? [];
    const max = Math.max(1, ...rows.map((r) => r.bookings));
    return [...rows]
      .sort((a, b) => b.bookings - a.bookings || b.clients - a.clients || b.specialists - a.specialists)
      .map((r) => ({
        ...r,
        known: !!this.countries.byId(r.countryId),
        divisions: countDivisions(r.governorates, divisionFor(r.countryName)),
        share: Math.round((r.bookings / max) * 100),
      }));
  });

  /** Narrows the whole app (topbar switcher) to that country. */
  protected openCountry(countryId: string): void {
    if (this.countries.byId(countryId)) this.scope.select(countryId);
  }

  // ── Governorates ──

  /** Arabic names from the countries catalog, by id and by English name (the API serves English). */
  private readonly governorateNames = computed(() => {
    const byId = new Map<string, string>();
    const byNameEn = new Map<string, string>();
    for (const c of this.countries.all()) {
      for (const g of c.governorates) {
        byId.set(g.id, g.name);
        if (g.nameEn) byNameEn.set(foldText(g.nameEn), g.name);
      }
    }
    return { byId, byNameEn };
  });

  private arabicGovernorate(name: string, id?: string): string {
    const names = this.governorateNames();
    return (id && names.byId.get(id)) || names.byNameEn.get(foldText(name)) || name;
  }

  protected readonly governorates = computed(() => {
    const rows = [...(this.data()?.bookingsByGovernorate ?? [])].sort((a, b) => b.bookings - a.bookings).slice(0, 8);
    return {
      labels: rows.map((r) => this.arabicGovernorate(r.governorateName, r.governorateId)),
      values: rows.map((r) => r.bookings),
    };
  });

  // ── Specialists & services ──

  protected readonly topSpecialists = computed(() => {
    const list = this.data()?.topSpecialists ?? [];
    const max = Math.max(1, ...list.map((t) => t.completedSessions));
    return list.slice(0, 5).map((t) => ({ ...t, pct: Math.round((t.completedSessions / max) * 100) }));
  });

  protected readonly services = computed(() => {
    const list = (this.data()?.topServices ?? []).slice(0, SHARE_COLORS.length);
    const top = Math.max(1, ...list.map((s) => s.percentage));
    return list.map((s, i) => ({ ...s, color: SHARE_COLORS[i], width: (s.percentage / top) * 100 }));
  });

  // ── Recent bookings ──

  protected readonly recent = computed(() =>
    (this.data()?.recentBookings ?? []).map((b) => ({
      ...b,
      governorate: b.clientGovernorateName ? this.arabicGovernorate(b.clientGovernorateName) : '',
    })),
  );
}
