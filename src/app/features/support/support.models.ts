import { IconName } from '../../shared/components/icon/icon.component';

/**
 * Support contact details shown in the apps (`/support`, edited through
 * `/admin/support`) and the complaints / suggestions users send
 * (`/admin/complaints`).
 */

export interface SupportInfo {
  phone: string;
  whatsApp: string;
  email: string;
  /** Where the support office is (free text). */
  address: string;
  latitude: number | null;
  longitude: number | null;
  /** Free text, e.g. "يوميًا من 9 صباحًا حتى 10 مساءً". */
  workingHours: string;
}

export const EMPTY_SUPPORT_INFO: SupportInfo = {
  phone: '',
  whatsApp: '',
  email: '',
  address: '',
  latitude: null,
  longitude: null,
  workingHours: '',
};

// ─────────── complaints ───────────

/** Wire values `Complaint` / `Suggestion`. */
export type ComplaintType = 'complaint' | 'suggestion';

export const COMPLAINT_TYPE_META: Record<ComplaintType, { label: string; chip: string }> = {
  complaint: { label: 'شكوى', chip: 'chip--red' },
  suggestion: { label: 'اقتراح', chip: 'chip--blue' },
};

/** Wire values `Open` / `InProgress` / `Resolved`. */
export type ComplaintStatus = 'open' | 'inProgress' | 'resolved';

export const COMPLAINT_STATUSES: readonly ComplaintStatus[] = ['open', 'inProgress', 'resolved'];

export const COMPLAINT_STATUS_META: Record<ComplaintStatus, { label: string; chip: string }> = {
  open: { label: 'مفتوحة', chip: 'chip--amber' },
  inProgress: { label: 'قيد المعالجة', chip: 'chip--blue' },
  resolved: { label: 'تم الحل', chip: 'chip--green' },
};

/** Wire values `Client` / `Specialist` / `Driver` — the `userType` list filter. */
export type ComplaintUserType = 'client' | 'specialist' | 'driver';

export const COMPLAINT_USER_TYPE_META: Record<ComplaintUserType, { label: string; one: string; route: string; icon: IconName }> = {
  client: { label: 'العملاء', one: 'عميل', route: '/customers', icon: 'users' },
  specialist: { label: 'الفنيون', one: 'فني', route: '/technicians', icon: 'stethoscope' },
  driver: { label: 'السائقون', one: 'سائق', route: '/drivers', icon: 'car' },
};

export interface Complaint {
  id: string;
  type: ComplaintType;
  bookingId: string | null;
  subject: string;
  message: string;
  status: ComplaintStatus;
  adminReply: string;
  repliedAt: string | null;
  createdAt: string | null;
  /** Who sent it — `null` until the backend serves it (`BACKEND_FEATURES.complaintSender`). */
  sender: ComplaintSender | null;
  bookingRef: string;
  repliedByAdminName: string;
}

export interface ComplaintSender {
  type: ComplaintUserType | null;
  id: string | null;
  name: string;
  phone: string;
  imageUrl: string | null;
  countryName: string;
}

/** Totals behind the KPIs (`/admin/complaints/summary`). */
export interface ComplaintSummary {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  complaints: number;
  suggestions: number;
}

/** Server-side list filters; `null` = no constraint. */
export interface ComplaintFilter {
  status: ComplaintStatus | null;
  userType: ComplaintUserType | null;
  countryId: string | null;
  /** The three below go to the API only with `BACKEND_FEATURES.complaintFilters`. */
  type: ComplaintType | null;
  search: string | null;
  /** `yyyy-MM-dd`. */
  fromDate: string | null;
  toDate: string | null;
}

export interface ComplaintUpdate {
  status: ComplaintStatus;
  reply: string;
}
