import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { IconComponent, IconName } from '../../../../shared/components/icon/icon.component';
import { CountriesStore } from '../../../countries/countries.store';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { CountryOptionsService } from '../../../countries/country-options.service';
import { AccountKind } from '../../account-options.service';
import { PartyFilter, PartyFilters, partyLocation } from '../../party-filters';
import { AccountPickerComponent } from '../account-picker/account-picker.component';

const SIDES: { kind: AccountKind; label: string; icon: IconName; account: string }[] = [
  { kind: 'client', label: 'العميل', icon: 'user', account: 'العميل' },
  { kind: 'specialist', label: 'الفني', icon: 'stethoscope', account: 'الفني' },
];

/**
 * Client and technician filters, one row each: country → governorate →
 * account. Changing a level clears the levels below it (they depend on it).
 */
@Component({
  selector: 'app-party-filters',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SelectComponent, AccountPickerComponent],
  template: `
    <div class="pf" role="group" aria-label="فلترة حسب العميل والفني">
      @for (side of sides; track side.kind) {
        @let f = value()[side.kind];
        @let country = countries.byId(f.countryId);
        <div class="pf__row">
          <span class="pf__label"><app-icon [name]="side.icon" [size]="15" /> {{ side.label }}</span>

          <app-select class="pf__field" size="sm" [options]="options.countries()" [value]="f.countryId" nullLabel="كل الدول"
            searchPlaceholder="ابحث باسم الدولة…" [ariaLabel]="'دولة ' + side.label" (valueChange)="setCountry(side.kind, $event)" />

          <app-select class="pf__field" size="sm" [options]="options.governorates(f.countryId)" [value]="f.governorateId"
            [nullLabel]="country ? 'كل ال' + country.division.plural : null" placeholder="اختر الدولة أولًا"
            [searchPlaceholder]="'ابحث في ال' + (country?.division?.plural ?? 'المحافظات') + '…'"
            [disabled]="!country?.governorates?.length" [ariaLabel]="(country?.division?.plural ?? 'المحافظات') + ' — ' + side.label"
            (valueChange)="setGovernorate(side.kind, $event)" />

          <app-account-picker class="pf__field pf__field--account" [kind]="side.kind" [location]="location(f)" [value]="f.accountId"
            [ariaLabel]="side.account" (valueChange)="setAccount(side.kind, $event)" />
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .pf { display: grid; gap: 8px; }
    .pf__row {
      display: grid;
      grid-template-columns: 74px minmax(150px, 1fr) minmax(150px, 1fr) minmax(200px, 1.4fr);
      align-items: center;
      gap: 8px;
    }
    .pf__label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--txt2); white-space: nowrap; }
    .pf__label app-icon { color: var(--pr); }
    .pf__field { min-width: 0; width: 100%; }
    @media (max-width: 991.98px) {
      .pf__row { grid-template-columns: 1fr 1fr; }
      .pf__label { grid-column: 1 / -1; }
      .pf__field--account { grid-column: 1 / -1; }
    }
  `],
})
export class PartyFiltersComponent {
  readonly value = input.required<PartyFilters>();
  readonly filtersChange = output<PartyFilters>();

  protected readonly countries = inject(CountriesStore);
  protected readonly options = inject(CountryOptionsService);
  protected readonly sides = SIDES;
  protected readonly location = partyLocation;

  protected setCountry(kind: AccountKind, id: string | number | null): void {
    this.patch(kind, { countryId: id === null ? null : String(id), governorateId: null, accountId: null });
  }

  protected setGovernorate(kind: AccountKind, id: string | number | null): void {
    this.patch(kind, { governorateId: id === null ? null : String(id), accountId: null });
  }

  protected setAccount(kind: AccountKind, id: string | null): void {
    this.patch(kind, { accountId: id });
  }

  private patch(kind: AccountKind, change: Partial<PartyFilter>): void {
    const current = this.value();
    this.filtersChange.emit({ ...current, [kind]: { ...current[kind], ...change } });
  }
}
