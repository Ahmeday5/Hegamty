import { foldText } from '../../utils/text-normalize.util';
import { SelectOption } from './select.model';

/**
 * Search over select options — pure functions, no Angular.
 *
 * - Text: case, Arabic diacritics/tatweel and the letters people type
 *   interchangeably (أ/إ/آ/ا, ى/ي, ة/ه) are ignored (`foldText`).
 * - Digits: Arabic-Indic and Persian digits count as Latin, and spaces,
 *   dashes, brackets and "+" are ignored — so "٠١٠ 123-45" finds "+2010012345".
 * - Every word of the query must match (in any order, in any field).
 */

const ARABIC_INDIC = /[٠-٩]/g;
const PERSIAN = /[۰-۹]/g;

/** Latin digits for any digit script. */
export function latinDigits(value: string): string {
  return value
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(PERSIAN, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Digits only (phone comparison). */
export function digitsOf(value: string): string {
  return latinDigits(value).replace(/\D/g, '');
}

/** Precomputed, comparable form of one option. */
export interface SearchEntry {
  text: string;
  digits: string;
}

export function searchEntry(option: Pick<SelectOption<string | number>, 'label' | 'hint' | 'keywords' | 'value'>): SearchEntry {
  const raw = [option.label, option.hint ?? '', ...(option.keywords ?? [])].join(' ');
  return { text: foldText(latinDigits(raw)), digits: digitsOf([option.hint ?? '', ...(option.keywords ?? [])].join(' ')) };
}

/** Minimum digits before a token is also compared as a phone number (avoids "1" matching everything). */
const PHONE_MIN_DIGITS = 3;

/** Predicate for a query; `null` when the query is blank (everything matches). */
export function createMatcher(query: string): ((entry: SearchEntry) => boolean) | null {
  const tokens = foldText(latinDigits(query)).split(' ').filter(Boolean);
  if (!tokens.length) return null;
  const parsed = tokens.map((t) => {
    const digits = digitsOf(t);
    // A token that's mostly a number ("010-123", "+20") is matched against phone digits as well.
    const numeric = digits.length >= PHONE_MIN_DIGITS && digits.length >= t.replace(/[\s+\-()]/g, '').length - 1;
    return { text: t, digits: numeric ? digits : '' };
  });
  return (entry) => parsed.every((p) => entry.text.includes(p.text) || (!!p.digits && entry.digits.includes(p.digits)));
}

/** Filters `options` by `query` (stable order). */
export function filterOptions<O extends SelectOption<string | number>>(options: readonly O[], entries: readonly SearchEntry[], query: string): O[] {
  const match = createMatcher(query);
  if (!match) return [...options];
  return options.filter((_, i) => match(entries[i]));
}
