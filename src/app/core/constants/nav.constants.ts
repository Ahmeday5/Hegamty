import { MenuSection } from '../models/menu-item.model';

/**
 * Sidebar navigation, grouped into sections. This is the file to edit when
 * adding/removing pages — the sidebar component only renders what's declared
 * here, filtered reactively by the current user's roles/permissions.
 *
 * `roles`/`permissions` are OR-gates: an item with both shows when the user
 * satisfies *either*. Omit both to make an item visible to everyone.
 */
export const NAV_SECTIONS: MenuSection[] = [
  {
    label: 'الرئيسية',
    items: [{ id: 'dashboard', label: 'لوحة التحكم', route: '/dashboard', icon: 'grid' }],
  },
  {
    // What the admin follows every day: live operations and what users ask for.
    label: 'المتابعة اليومية',
    items: [
      { id: 'bookings', label: 'الحجوزات', route: '/bookings', icon: 'calendar' },
      { id: 'complaints', label: 'الشكاوى والاقتراحات', route: '/support/complaints', icon: 'inbox', badge: 'openComplaints' },
      { id: 'notifications', label: 'الإشعارات', route: '/notifications', icon: 'bell', badge: 'unreadNotifications' },
      { id: 'reviews', label: 'التقييمات', route: '/reviews', icon: 'star' },
    ],
  },
  {
    // Technicians first: they're the ones waiting for review / approval.
    label: 'الحسابات',
    items: [
      { id: 'technicians', label: 'الفنيون', route: '/technicians', icon: 'stethoscope', badge: 'pendingSpecialists' },
      { id: 'customers', label: 'العملاء', route: '/customers', icon: 'users' },
      { id: 'drivers', label: 'السائقون', route: '/drivers', icon: 'car' },
    ],
  },
  {
    // Set up once, edited occasionally — general to specific.
    label: 'الكتالوج والاشتراكات',
    items: [
      { id: 'categories', label: 'أقسام الخدمات', route: '/service-categories', icon: 'filter' },
      { id: 'services', label: 'الخدمات', route: '/services', icon: 'droplet' },
      { id: 'packages', label: 'باقات الفنيين', route: '/packages', icon: 'award' },
    ],
  },
  {
    label: 'محتوى التطبيق',
    items: [
      { id: 'support-info', label: 'بيانات الدعم', route: '/support/info', icon: 'phone' },
      { id: 'about-us', label: 'من نحن', route: '/content/about-us', icon: 'heart' },
      { id: 'privacy-policy', label: 'سياسة الخصوصية', route: '/content/privacy-policy', icon: 'shield' },
    ],
  },
  {
    label: 'الإعدادات',
    items: [{ id: 'countries', label: 'الدول', route: '/countries', icon: 'globe' }],
  },
];
