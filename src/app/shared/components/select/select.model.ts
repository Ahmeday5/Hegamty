import { IconName } from '../icon/icon.component';

/** Visual shown before an option's label. Kept generic so `shared/` never imports a feature. */
export type SelectLeading =
  /** A flag image (e.g. `flagUrl(iso)`); `null` src falls back to the label's initial. */
  | { type: 'flag'; src: string | null }
  /** A person's photo, falling back to initials. */
  | { type: 'avatar'; src: string | null; name: string }
  | { type: 'icon'; name: IconName };

export interface SelectOption<V extends string | number = string> {
  /** Bound value. Must be unique within the list. */
  value: V;
  /** Main line — shown in the list and in the closed control. */
  label: string;
  /** Secondary line (e.g. a phone number). Searched too; digits match regardless of formatting. */
  hint?: string;
  /** Extra search terms that aren't displayed (English name, code …). */
  keywords?: readonly string[];
  leading?: SelectLeading;
  disabled?: boolean;
}

/** Value emitted when the "all / none" row (`nullLabel`) or the clear button is used. */
export type SelectValue<V extends string | number = string> = V | null;
