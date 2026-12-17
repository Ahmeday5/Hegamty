import { ApiError } from '../models/api-response.model';

/**
 * Error display rules (backend contract):
 *
 * - `message` is always Arabic and shown as-is.
 * - `errors` (field → messages) go next to their fields. Forms that render
 *   them per field read `apiFieldErrors(err)` and pass `{ withFields: false }`
 *   here; everywhere else the field messages are appended to the message.
 * - Exception: "بيانات غير صحيحة." (unknown enum value / wrong type) carries
 *   technical English `errors` — those are never shown.
 */

/** The backend's generic "malformed request" message, whose `errors` are technical. */
const TECHNICAL_INVALID_DATA = 'بيانات غير صحيحة.';

export function isTechnicalInvalidData(err: ApiError | null | undefined): boolean {
  return err?.message?.trim() === TECHNICAL_INVALID_DATA;
}

/** `Reply` / `reply` / `$.reply` → `reply`, so templates can look fields up by their camelCase name. */
function fieldKey(raw: string): string {
  const last = raw.replace(/^\$\.?/, '').split('.').pop() ?? raw;
  return last.charAt(0).toLowerCase() + last.slice(1);
}

/**
 * Field errors by camelCase field name (first message of each). Empty for
 * the technical "invalid data" case.
 */
export function apiFieldErrors(err: ApiError | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!err?.fieldErrors || isTechnicalInvalidData(err)) return out;
  for (const [k, v] of Object.entries(err.fieldErrors)) {
    const msg = Array.isArray(v) ? v.find(Boolean) : v;
    if (typeof msg === 'string' && msg.trim()) out[fieldKey(k)] = msg.trim();
  }
  return out;
}

/**
 * User-facing message for an `ApiError`: the backend's `message`, plus its
 * field messages unless `withFields: false` (the form shows them per field).
 * The fallback is used only when the server sent nothing usable.
 */
export function apiErrorToMessage(
  err: ApiError | undefined | null,
  fallback: string,
  options: { withFields?: boolean } = {},
): string {
  if (!err) return fallback;
  const message = err.message?.trim() ?? '';
  const withFields = options.withFields ?? true;
  const fields = withFields ? Object.values(apiFieldErrors(err)).filter((f) => f !== message) : [];
  if (message && fields.length) return `${message} ${fields.join(' — ')}`;
  return message || fields.join(' — ') || fallback;
}
