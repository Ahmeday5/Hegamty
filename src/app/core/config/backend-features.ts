/**
 * Backend features the dashboard is already wired for but that the API
 * doesn't serve yet. Flip a flag to `true` once the backend ships the item
 * (the backend's front-end prompt names the flag for each one) — no other
 * code change should be needed.
 *
 * Keep every flag `false` until the endpoint is live: a `true` flag makes
 * the dashboard call the new endpoint / read the new fields.
 */
const FLAGS = {
  /** SignalR hub `/hubs/admin` (`notificationReceived`, `unreadCountChanged`, `broadcastStatusChanged`). Off = poll every 60s. */
  realtimeNotifications: false,
  /** `ComplaintDto.userType/userId/userName/userPhone/userImageUrl/countryName/bookingRef/repliedByAdminName`. */
  complaintSender: false,
  /** `GET /admin/complaints` accepts `type`, `search`, `fromDate`, `toDate`. */
  complaintFilters: false,
  /** `GET /admin/complaints/summary` → `{ total, open, inProgress, resolved, complaints, suggestions }`. */
  complaintsSummary: false,
  /** `GET /admin/support` (instead of the public `GET /support`). */
  adminSupportRead: false,
  /** `CountryPerformanceDto.activeServicesCount/activePackagesCount` on `/admin/dashboard`. */
  countryActiveCounts: false,
};

export type BackendFeature = keyof typeof FLAGS;

/** Typed as plain booleans so code behind a `false` flag still type-checks. */
export const BACKEND_FEATURES: Readonly<Record<BackendFeature, boolean>> = FLAGS;
