/**
 * Backend features the dashboard is wired for, one switch each. All are on:
 * the backend shipped them (see the backend's front-end prompt v2). Turning
 * one off falls back to the previous behaviour.
 */
const FLAGS = {
  /** SignalR hub `/hubs/admin` (`notificationReceived`, `unreadCountChanged`, `broadcastStatusChanged`, `dashboardChanged`). Polling stays as a fallback. */
  realtimeNotifications: true,
  /** `ComplaintAdminDto.userType/userId/userName/userPhone/userImageUrl/countryName/bookingRef/repliedByAdminName`. */
  complaintSender: true,
  /** `GET /admin/complaints` accepts `type`, `search`, `fromDate`, `toDate`. */
  complaintFilters: true,
  /** `GET /admin/complaints/summary` → `{ total, open, inProgress, resolved, complaints, suggestions }`. */
  complaintsSummary: true,
  /** `GET /admin/support` (instead of the public `GET /support`). */
  adminSupportRead: true,
  /** `CountryPerformanceDto.activeServicesCount/activePackagesCount` on `/admin/dashboard`. */
  countryActiveCounts: true,
  /** `IncludeDeleted` on the clients / specialists / drivers lists and their `/summary` (the "deleted only" view). */
  accountsIncludeDeleted: true,
  /**
   * Requested from the backend: `OnlyDeleted=true` on the 3 lists and their `/summary`.
   * Off = the deleted-only view filters and pages in the browser (see `deleted-accounts.ts`).
   */
  accountsDeletedOnlyFilter: false,
};

export type BackendFeature = keyof typeof FLAGS;

/** Typed as plain booleans so code behind a `false` flag still type-checks. */
export const BACKEND_FEATURES: Readonly<Record<BackendFeature, boolean>> = FLAGS;
