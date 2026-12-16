import { IconName } from '../../shared/components/icon/icon.component';

/**
 * Notifications (`/admin/notifications/*`, `/admin/{owner}/{id}/notifications`).
 *
 * - **Admin notifications** feed the topbar bell: events the backend raises
 *   for the dashboard (new technician, cancelled booking, new complaint …).
 * - **Account notifications** are what a client / technician / driver
 *   received in their app — shown read-only on their profile.
 * - **Broadcasts** are messages the admin sends from the dashboard.
 */

/** Wire enum `NotificationType`, kept verbatim (PascalCase). */
export type NotificationType =
  | 'General'
  | 'BookingCreated'
  | 'BookingConfirmed'
  | 'BookingCancelled'
  | 'BookingCompleted'
  | 'DriverAssigned'
  | 'DriverAccepted'
  | 'DriverRejected'
  | 'TripStarted'
  | 'DriverArrived'
  | 'SpecialistRegistered'
  | 'SpecialistApproved'
  | 'SpecialistRejected'
  | 'DriverRegistered'
  | 'AccountBanned'
  | 'AccountUnbanned'
  | 'SubscriptionCreated'
  | 'SubscriptionExpiring'
  | 'SubscriptionExpired'
  | 'ReviewCreated'
  | 'DriverReviewCreated'
  | 'AdminMessage'
  | 'ComplaintCreated'
  | 'ComplaintReplied';

export type NoteTone = 'green' | 'blue' | 'amber' | 'red' | 'purple' | 'teal' | 'pink' | 'slate';

export const NOTIFICATION_TYPE_META: Record<NotificationType, { label: string; icon: IconName; tone: NoteTone }> = {
  General: { label: 'إشعار عام', icon: 'bell', tone: 'slate' },
  BookingCreated: { label: 'حجز جديد', icon: 'calendar', tone: 'green' },
  BookingConfirmed: { label: 'تأكيد حجز', icon: 'check-circle', tone: 'green' },
  BookingCancelled: { label: 'إلغاء حجز', icon: 'ban', tone: 'red' },
  BookingCompleted: { label: 'اكتمال حجز', icon: 'check', tone: 'teal' },
  DriverAssigned: { label: 'تعيين سائق', icon: 'car', tone: 'blue' },
  DriverAccepted: { label: 'قبول السائق', icon: 'car', tone: 'green' },
  DriverRejected: { label: 'رفض السائق', icon: 'car', tone: 'red' },
  TripStarted: { label: 'بدء الرحلة', icon: 'car', tone: 'blue' },
  DriverArrived: { label: 'وصول السائق', icon: 'map-pin', tone: 'teal' },
  SpecialistRegistered: { label: 'فني جديد بانتظار المراجعة', icon: 'user-plus', tone: 'blue' },
  SpecialistApproved: { label: 'قبول فني', icon: 'check-circle', tone: 'green' },
  SpecialistRejected: { label: 'رفض فني', icon: 'x', tone: 'red' },
  DriverRegistered: { label: 'سائق جديد', icon: 'user-plus', tone: 'blue' },
  AccountBanned: { label: 'حظر حساب', icon: 'ban', tone: 'red' },
  AccountUnbanned: { label: 'رفع الحظر', icon: 'unlock', tone: 'green' },
  SubscriptionCreated: { label: 'اشتراك جديد', icon: 'wallet', tone: 'purple' },
  SubscriptionExpiring: { label: 'اشتراك يقترب من الانتهاء', icon: 'clock', tone: 'amber' },
  SubscriptionExpired: { label: 'انتهاء اشتراك', icon: 'clock', tone: 'red' },
  ReviewCreated: { label: 'تقييم جديد', icon: 'star', tone: 'amber' },
  DriverReviewCreated: { label: 'تقييم سائق جديد', icon: 'star', tone: 'amber' },
  AdminMessage: { label: 'رسالة من الإدارة', icon: 'send', tone: 'teal' },
  ComplaintCreated: { label: 'شكوى / اقتراح جديد', icon: 'message', tone: 'pink' },
  ComplaintReplied: { label: 'رد على شكوى', icon: 'message', tone: 'teal' },
};

/** Unknown types (added on the server later) read as `General`. */
export function notificationTypeFromWire(raw: string | null | undefined): NotificationType {
  const v = raw?.trim() ?? '';
  const hit = (Object.keys(NOTIFICATION_TYPE_META) as NotificationType[]).find((t) => t.toLowerCase() === v.toLowerCase());
  return hit ?? 'General';
}

/** What a notification points at — `entityType` + `entityId` on the wire. */
export type EntityType = 'Booking' | 'Specialist' | 'Driver' | 'Client' | 'Complaint' | 'Review' | 'DriverReview' | 'Subscription';

export interface AdminNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: EntityType | null;
  entityId: string | null;
  countryId: string | null;
  countryName: string;
  read: boolean;
  createdAt: string | null;
}

export interface AccountNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  read: boolean;
  readAt: string | null;
  createdAt: string | null;
  /** Set when the admin sent it from the dashboard. */
  sentByAdminName: string;
}

export interface AccountNotificationsPage {
  items: AccountNotification[];
  count: number;
  totalPages: number;
  unreadCount: number;
}

// ─────────── sending ───────────

/** Wire enum `NotificationAudience`. */
export type NotificationAudience = 'Users' | 'AllClients' | 'AllSpecialists' | 'AllDrivers' | 'Everyone';
/** Wire enum `RecipientType` (without `Admin`). */
export type RecipientType = 'Client' | 'Specialist' | 'Driver';

export const AUDIENCE_META: Record<Exclude<NotificationAudience, 'Users'>, { label: string; icon: IconName }> = {
  AllClients: { label: 'كل العملاء', icon: 'users' },
  AllSpecialists: { label: 'كل الفنيين', icon: 'stethoscope' },
  AllDrivers: { label: 'كل السائقين', icon: 'car' },
  Everyone: { label: 'الجميع', icon: 'globe' },
};

export const RECIPIENT_META: Record<RecipientType, { label: string; one: string }> = {
  Client: { label: 'العملاء', one: 'العميل' },
  Specialist: { label: 'الفنيون', one: 'الفني' },
  Driver: { label: 'السائقون', one: 'السائق' },
};

export interface SendNotification {
  audience: NotificationAudience;
  /** Required when `audience` is `Users`. */
  recipientType: RecipientType | null;
  recipientIds: string[];
  countryId: string | null;
  governorateId: string | null;
  title: string;
  body: string;
}

export type BroadcastStatus = 'Queued' | 'Sending' | 'Sent' | 'Failed';

export const BROADCAST_STATUS_META: Record<BroadcastStatus, { label: string; chip: string }> = {
  Queued: { label: 'في الانتظار', chip: 'chip--slate' },
  Sending: { label: 'جارٍ الإرسال', chip: 'chip--blue' },
  Sent: { label: 'تم الإرسال', chip: 'chip--green' },
  Failed: { label: 'فشل', chip: 'chip--red' },
};

export interface SendResult {
  broadcastId: string;
  recipientsCount: number;
  status: BroadcastStatus;
}

export interface Broadcast {
  id: string;
  title: string;
  body: string;
  audience: NotificationAudience;
  recipientType: RecipientType | null;
  countryName: string;
  recipientsCount: number;
  readCount: number;
  status: BroadcastStatus;
  sentByAdminName: string;
  createdAt: string | null;
  completedAt: string | null;
}

/** Route (and query) a notification opens, or `null` when there's nothing to open. */
export function entityLink(type: EntityType | null, id: string | null): { path: string[]; query?: Record<string, string> } | null {
  if (!type || !id) return null;
  switch (type) {
    case 'Specialist':
      return { path: ['/technicians', id] };
    case 'Driver':
      return { path: ['/drivers', id] };
    case 'Client':
      return { path: ['/customers', id] };
    case 'Booking':
      return { path: ['/bookings'], query: { booking: id } };
    case 'Complaint':
      return { path: ['/support/complaints'], query: { open: id } };
    case 'Review':
      return { path: ['/reviews'] };
    case 'Subscription':
      return { path: ['/packages'] };
    case 'DriverReview':
      return { path: ['/drivers'] };
    default:
      return null;
  }
}
