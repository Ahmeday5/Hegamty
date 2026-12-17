import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/auth/services/auth.service';
import { LayoutService } from '../../../core/services/layout.service';
import { DialogService } from '../../../core/services/dialog.service';
import { IconComponent, IconName } from '../../../shared/components/icon/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { RelTimePipe } from '../../../shared/pipes/format.pipes';
import { formatLongDate } from '../../../shared/utils/format.util';
import { CountriesStore } from '../../../features/countries/countries.store';
import { ALL_COUNTRIES, CountryScopeService } from '../../../features/countries/country-scope.service';
import { CountryFlagComponent } from '../../../features/countries/country-flag.component';
import { ToastService } from '../../../core/services/toast.service';
import { filterOptions, searchEntry } from '../../../shared/components/select/select-search';
import { CountryOptionsService } from '../../../features/countries/country-options.service';
import { AdminNotificationsStore } from '../../../features/notifications/admin-notifications.store';
import { AdminNotification, NOTIFICATION_TYPE_META, entityLink } from '../../../features/notifications/notifications.models';

const ROLE_LABELS: Record<string, string> = {
  Admin: 'مدير النظام',
  Manager: 'مدير',
  Staff: 'موظف',
};

/** Lists searched on the server — the query is handed to the page as `?q=`. */
const LIVE_SEARCHES = [
  { route: '/customers', label: 'البحث في العملاء', icon: 'users' },
  { route: '/technicians', label: 'البحث في الفنيين', icon: 'stethoscope' },
  { route: '/drivers', label: 'البحث في السائقين', icon: 'car' },
] as const satisfies readonly { route: string; label: string; icon: IconName }[];

type SearchHit = (typeof LIVE_SEARCHES)[number];

@Component({
  selector: 'app-topbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, AvatarComponent, RelTimePipe, CountryFlagComponent],
  templateUrl: './topbar.component.html',
  styleUrl: './topbar.component.scss',
})
export class TopbarComponent {
  private readonly authService = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly layout = inject(LayoutService);
  protected readonly scope = inject(CountryScopeService);
  protected readonly countries = inject(CountriesStore).all;
  private readonly countryOptions = inject(CountryOptionsService);
  /** Country menu search — same matching as every `app-select` (Arabic-aware, English name, currency). */
  protected readonly countryTerm = signal('');
  protected readonly countrySearchable = computed(() => this.countries().length > 7);
  private readonly countryEntries = computed(() => this.countryOptions.countries().map(searchEntry));
  protected readonly visibleCountries = computed(() => {
    const ids = new Set(filterOptions(this.countryOptions.countries(), this.countryEntries(), this.countryTerm()).map((o) => o.value));
    return this.countries().filter((c) => ids.has(c.id));
  });
  private readonly toast = inject(ToastService);
  protected readonly ALL = ALL_COUNTRIES;

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  protected readonly currentUser = this.authService.currentUser;
  protected readonly roleLabel = computed(() => {
    const role = this.currentUser()?.role ?? '';
    return ROLE_LABELS[role] ?? role;
  });
  protected readonly today = formatLongDate(new Date());

  // ── Global search ──
  protected readonly term = signal('');
  protected readonly searchFocused = signal(false);
  protected readonly activeIndex = signal(0);
  /** Every accounts list searches on the server — the hits hand the term to the chosen list. */
  protected readonly results = computed<readonly SearchHit[]>(() => (this.term().trim().length < 2 ? [] : LIVE_SEARCHES));
  protected readonly showResults = computed(() => this.searchFocused() && this.term().trim().length >= 2);

  // ── Menus ──
  protected readonly openMenu = signal<'country' | 'notes' | 'user' | null>(null);
  protected readonly notifications = inject(AdminNotificationsStore);
  protected readonly noteMeta = NOTIFICATION_TYPE_META;
  protected readonly unread = this.notifications.unread;
  /** "99+" past two digits. */
  protected readonly unreadLabel = computed(() => (this.unread() > 99 ? '99+' : String(this.unread())));

  constructor() {
    this.notifications.start(inject(DestroyRef));
  }

  protected toggleMenu(menu: 'country' | 'notes' | 'user', event: Event): void {
    event.stopPropagation();
    this.openMenu.update((m) => (m === menu ? null : menu));
    if (menu === 'country') this.countryTerm.set('');
    if (menu === 'notes' && this.openMenu() === 'notes') this.notifications.refresh();
  }

  /** Marks it read and opens what it points at (if anything). */
  protected openNote(n: AdminNotification): void {
    this.notifications.markRead(n);
    const link = entityLink(n.entityType, n.entityId);
    if (!link) return;
    this.openMenu.set(null);
    void this.router.navigate(link.path, { queryParams: link.query });
  }

  protected removeNote(n: AdminNotification, event: Event): void {
    event.stopPropagation();
    this.notifications.remove(n);
  }

  protected goTo(path: string): void {
    this.openMenu.set(null);
    void this.router.navigateByUrl(path);
  }

  protected selectCountry(id: string): void {
    this.openMenu.set(null);
    if (id === this.scope.selected()) return;
    this.scope.select(id);
    this.toast.info(id === ALL_COUNTRIES ? 'يتم الآن عرض بيانات كل الدول' : `يتم الآن عرض بيانات ${this.scope.label()} فقط`);
  }

  protected markAllRead(): void {
    this.notifications.markAllRead();
  }

  protected onSearchInput(value: string): void {
    this.term.set(value);
    this.activeIndex.set(0);
  }

  protected onSearchKey(event: KeyboardEvent): void {
    const rows = this.results();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex.update((i) => Math.min(i + 1, rows.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex.update((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const hit = rows[this.activeIndex()];
      if (hit) this.openHit(hit);
    } else if (event.key === 'Escape') {
      (event.target as HTMLInputElement).blur();
    }
  }

  protected openHit(hit: SearchHit): void {
    const q = this.term().trim();
    this.term.set('');
    this.searchFocused.set(false);
    this.searchInput()?.nativeElement.blur();
    this.router.navigate([hit.route], { queryParams: { q } });
  }

  protected onSearchBlur(): void {
    // Delay so a click on a result registers before the list unmounts.
    setTimeout(() => this.searchFocused.set(false), 150);
  }

  /** Ctrl/⌘ + K focuses the global search from anywhere. */
  @HostListener('document:keydown', ['$event'])
  protected onGlobalKey(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.searchInput()?.nativeElement.focus();
    }
    if (event.key === 'Escape') this.openMenu.set(null);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.openMenu.set(null);
  }

  protected logout(): void {
    this.openMenu.set(null);
    this.dialog
      .confirm({
        title: 'تسجيل الخروج',
        message: 'هل أنت متأكد أنك تريد تسجيل الخروج؟',
        confirmText: 'تسجيل الخروج',
        type: 'warning',
      })
      .then((confirmed) => {
        if (confirmed) {
          this.authService.logout();
          this.layout.closeMobile();
        }
      });
  }
}
