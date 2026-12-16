/**
 * Dashboard presentation constants. The figures themselves come from
 * `GET /admin/dashboard` (see `DashboardStore`).
 */

/** Window of the bookings chart — both sliced from the server's 30-day daily series. */
export type Period = 'week' | 'month';

export const PERIODS: { id: Period; label: string; days: number }[] = [
  { id: 'week', label: '7 أيام', days: 7 },
  { id: 'month', label: '30 يومًا', days: 30 },
];

export const SERIES_COLORS = { current: '#0f7c84', previous: '#f7b27a' } as const;

export const SHARE_COLORS = ['#0f7c84', '#2563eb', '#7c3aed', '#0d9488', '#db2777', '#d97706'] as const;

/** Query param holding the day filter, so a filtered view can be shared or bookmarked. */
export const DATE_PARAM = 'date';
