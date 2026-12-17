import { Injectable, computed, inject } from '@angular/core';
import { SelectOption } from '../../shared/components/select/select.model';
import { CountriesStore } from './countries.store';
import { Country } from './countries.models';
import { flagUrl } from './country-registry';

const NONE: SelectOption[] = [];

/**
 * Countries and governorates as `app-select` options — the single place
 * pickers get them from, so every dropdown shows the same flags, labels and
 * search terms (Arabic name, English name, currency).
 */
@Injectable({ providedIn: 'root' })
export class CountryOptionsService {
  private readonly store = inject(CountriesStore);

  /** Every country, flag first, in the store's (Arabic) order. */
  readonly countries = computed<SelectOption[]>(() => this.store.all().map(toCountryOption));

  /** Built once per country object (the store replaces it on change), so templates can call this freely. */
  private readonly governorateCache = new WeakMap<Country, SelectOption[]>();

  /** A country's governorates; empty for an unknown / missing country. */
  governorates(countryId: string | null | undefined): SelectOption[] {
    const c = countryId ? this.store.byId(countryId) : undefined;
    if (!c) return NONE;
    let list = this.governorateCache.get(c);
    if (!list) {
      list = c.governorates.map((g) => ({ value: g.id, label: g.name, keywords: g.nameEn ? [g.nameEn] : undefined }));
      this.governorateCache.set(c, list);
    }
    return list;
  }

  /** What the scoped country calls its divisions ("المحافظات", "المناطق" …). */
  divisionPlural(countryId: string | null | undefined): string {
    return (countryId && this.store.byId(countryId)?.division.plural) || 'المحافظات';
  }
}

export function toCountryOption(c: Country): SelectOption {
  return {
    value: c.id,
    label: c.name,
    keywords: [c.nameEn, c.currency].filter(Boolean),
    leading: { type: 'flag', src: c.iso ? flagUrl(c.iso) : null },
  };
}
