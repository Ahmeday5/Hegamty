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
    label: 'العمليات',
    items: [
      { id: 'bookings', label: 'الحجوزات', route: '/bookings', icon: 'calendar' },
      { id: 'reviews', label: 'التقييمات', route: '/reviews', icon: 'star' },
      { id: 'services', label: 'الخدمات', route: '/services', icon: 'droplet' },
      { id: 'categories', label: 'اقسام الخدمات', route: '/service-categories', icon: 'filter' },
      { id: 'packages', label: 'باقات الفنيين', route: '/packages', icon: 'award' },
    ],
  },
  {
    label: 'إدارة الحسابات',
    items: [
      { id: 'customers', label: 'العملاء', route: '/customers', icon: 'users' },
      { id: 'technicians', label: 'الفنيون', route: '/technicians', icon: 'stethoscope' },
      { id: 'drivers', label: 'السائقون', route: '/drivers', icon: 'car' },
    ],
  },
  {
    label: 'محتوى التطبيق',
    items: [
      { id: 'about-us', label: 'من نحن', route: '/content/about-us', icon: 'heart' },
      { id: 'privacy-policy', label: 'سياسة الخصوصية', route: '/content/privacy-policy', icon: 'shield' },
    ],
  },
  {
    label: 'الدعم',
    items: [
      { id: 'notifications', label: 'الإشعارات', route: '/notifications', icon: 'bell' },
      { id: 'complaints', label: 'الشكاوى والاقتراحات', route: '/support/complaints', icon: 'inbox' },
      { id: 'support-info', label: 'بيانات الدعم', route: '/support/info', icon: 'phone' },
    ],
  },
  {
    label: 'الإعدادات',
    items: [{ id: 'countries', label: 'الدول', route: '/countries', icon: 'globe' }],
  },
];
