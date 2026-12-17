import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LayoutService } from '../../../core/services/layout.service';
import { NAV_SECTIONS } from '../../../core/constants/nav.constants';
import { IconComponent, IconName } from '../../../shared/components/icon/icon.component';
import { AuthService } from '../../../core/auth/services/auth.service';
import { MenuBadge, MenuItem } from '../../../core/models/menu-item.model';
import { AdminNotificationsStore } from '../../../features/notifications/admin-notifications.store';
import { AdminCountersStore } from '../../../features/admin-counters/admin-counters.store';
import { environment } from '../../../../environments/environment';

/** Badge colour: accent = informational, amber = waiting on the admin, red = needs attention. */
type BadgeTone = 'accent' | 'amber' | 'red';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.scss',
})
export class SidebarComponent {
  protected readonly layout = inject(LayoutService);
  private readonly auth = inject(AuthService);
  protected readonly version = environment.appVersion;

  private readonly notifications = inject(AdminNotificationsStore);
  private readonly counters = inject(AdminCountersStore);

  /** Live counters by badge key (0 hides the badge), with what they count for screen readers. */
  private readonly badges = computed<Record<MenuBadge, { count: number; tone: BadgeTone; label: string }>>(() => ({
    unreadNotifications: { count: this.notifications.unread(), tone: 'accent', label: 'إشعار غير مقروء' },
    openComplaints: { count: this.counters.openComplaints(), tone: 'red', label: 'شكوى أو اقتراح مفتوح' },
    pendingSpecialists: { count: this.counters.pendingSpecialists(), tone: 'amber', label: 'فني بانتظار المراجعة' },
  }));

  constructor() {
    this.counters.start(inject(DestroyRef));
  }

  protected badgeOf(item: MenuItem): { text: string; tone: BadgeTone; label: string } | null {
    const b = item.badge ? this.badges()[item.badge] : null;
    if (!b || b.count <= 0) return null;
    return { text: b.count > 99 ? '99+' : String(b.count), tone: b.tone, label: `${b.count} ${b.label}` };
  }

  /**
   * Sidebar reflows whenever the user's permission set changes (login,
   * cross-tab session refresh). Sections whose items all evaluate to
   * hidden are dropped wholesale so we don't render orphan headers.
   */
  protected readonly visibleSections = computed(() => {
    const set = this.auth.permissionSet();
    const role = this.auth.currentUser()?.role;
    return NAV_SECTIONS
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => this.isVisible(item, set, role)),
      }))
      .filter((section) => section.items.length > 0);
  });

  private isVisible(item: MenuItem, permissions: ReadonlySet<string>, role: string | undefined): boolean {
    const hasPermGate = !!item.permissions?.length;
    const hasRoleGate = !!item.roles?.length;
    // No gate at all → visible to everyone.
    if (!hasPermGate && !hasRoleGate) return true;
    // Gates are OR-ed: an item declaring both shows when the user satisfies
    // *either*. Items with a single gate are unaffected.
    const permMatch = hasPermGate && item.permissions!.some((p) => permissions.has(p));
    const roleMatch = hasRoleGate && !!role && item.roles!.includes(role);
    return permMatch || roleMatch;
  }

  protected iconName(item: MenuItem): IconName {
    return (item.icon as IconName) ?? 'grid';
  }
}
