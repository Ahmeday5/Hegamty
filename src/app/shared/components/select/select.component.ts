import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Optional,
  Self,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ControlValueAccessor, NgControl } from '@angular/forms';
import { AvatarComponent } from '../avatar/avatar.component';
import { IconComponent } from '../icon/icon.component';
import { SearchEntry, filterOptions, searchEntry } from './select-search';
import { SelectOption } from './select.model';

type Value = string | number;

/** Panel height budget; it opens upward when less than this fits below. */
const PANEL_MAX_HEIGHT = 340;
const PANEL_MIN_WIDTH = 220;
const GAP = 4;
/** Rows past this are not rendered until the search narrows the list (keeps huge lists instant). */
const DEFAULT_MAX_RENDERED = 100;
/** `searchable: 'auto'` shows the search box above this many options. */
const AUTO_SEARCH_THRESHOLD = 7;

let nextId = 0;

/**
 * The dashboard's one dropdown. Replaces native `<select>` everywhere.
 *
 *   <app-select formControlName="countryId" [options]="countries()" placeholder="اختر الدولة" />
 *   <app-select [value]="gov()" (valueChange)="setGov($event)" [options]="govs()" nullLabel="كل المحافظات" size="sm" />
 *
 * - Works as a form control (`formControlName` / `ngModel`) or with
 *   `[value]` + `(valueChange)`.
 * - Search box appears on its own for long lists (`searchable="auto"`):
 *   Arabic-aware text matching plus phone matching that ignores formatting
 *   and digit script (see `select-search.ts`).
 * - `nullLabel` adds a first row whose value is `null` ("كل الدول"); the
 *   closed control shows it when nothing is selected.
 * - Full keyboard support (WAI-ARIA combobox/listbox), opens upward when
 *   there's no room below, and only renders the first `maxRendered`
 *   matches so lists of thousands stay instant.
 * - The panel is portalled to `<body>` with fixed positioning, so modals,
 *   tables and animated sections can't clip it.
 */
@Component({
  selector: 'app-select',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, IconComponent, AvatarComponent],
  templateUrl: './select.component.html',
  styleUrl: './select.component.scss',
  host: {
    '[class.app-select--sm]': "size() === 'sm'",
    '[class.app-select--block]': 'block()',
  },
})
export class SelectComponent implements ControlValueAccessor {
  // ── data ──
  readonly options = input<readonly SelectOption<Value>[]>([]);
  /** Standalone use (without a form directive). Ignored when bound to a form control. */
  readonly value = input<Value | null | undefined>(undefined);
  readonly valueChange = output<Value | null>();

  // ── texts ──
  readonly placeholder = input('اختر…');
  readonly searchPlaceholder = input('ابحث…');
  readonly emptyText = input('لا توجد نتائج مطابقة');
  /** Adds a first row with value `null` (e.g. "كل الدول"). */
  readonly nullLabel = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);
  /** `id` of the trigger, for `<label for>`. */
  readonly inputId = input<string | null>(null);

  // ── behaviour ──
  readonly searchable = input<boolean | 'auto'>('auto');
  /** Shows a × to reset to `null` (when there's no `nullLabel` row to pick instead). */
  readonly clearable = input(false);
  readonly disabled = input(false);
  readonly loading = input(false);
  /** Forces the invalid look (otherwise read from the bound form control). */
  readonly invalid = input(false);
  readonly size = input<'sm' | 'md'>('md');
  /** Stretch to the container's width (forms). Toolbars keep their own width. */
  readonly block = input(true);
  readonly maxRendered = input(DEFAULT_MAX_RENDERED);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly uid = `app-select-${++nextId}`;
  protected readonly isOpen = signal(false);
  protected readonly term = signal('');
  protected readonly activeIndex = signal(0);
  protected readonly placement = signal<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number }>({
    left: 0,
    width: 0,
    maxHeight: PANEL_MAX_HEIGHT,
  });

  private readonly current = signal<Value | null>(null);
  protected readonly currentValue = this.current.asReadonly();
  private readonly cvaDisabled = signal(false);
  private typeahead = { text: '', at: 0 };
  private onChange: (v: Value | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  private readonly reposition = () => this.place();

  constructor(@Self() @Optional() private readonly ngControl: NgControl | null) {
    if (this.ngControl) this.ngControl.valueAccessor = this;

    // Standalone mode: `[value]` drives the selection.
    effect(
      () => {
        const v = this.value();
        if (!this.ngControl && v !== undefined) untracked(() => this.current.set(v));
      },
      { allowSignalWrites: true },
    );

    // Move the open panel under <body> (Angular keeps its bindings) and keep it placed.
    effect(() => {
      const el = this.panel()?.nativeElement;
      if (!el) return;
      document.body.appendChild(el);
      untracked(() => this.place());
    });

    // Keep the highlighted row in view.
    effect(() => {
      const i = this.activeIndex();
      if (!this.isOpen()) return;
      queueMicrotask(() => this.list()?.nativeElement.querySelector<HTMLElement>(`[data-index="${i}"]`)?.scrollIntoView({ block: 'nearest' }));
    });

    inject(DestroyRef).onDestroy(() => this.detachListeners());
  }

  // ─────────── derived state ───────────

  protected readonly isDisabled = computed(() => this.disabled() || this.cvaDisabled());

  /** Search index, rebuilt only when the options change. */
  private readonly entries = computed<SearchEntry[]>(() => this.options().map(searchEntry));

  protected readonly showSearch = computed(() => {
    const s = this.searchable();
    return s === 'auto' ? this.options().length > AUTO_SEARCH_THRESHOLD : s;
  });

  protected readonly matches = computed(() => filterOptions(this.options(), this.entries(), this.term()));
  protected readonly rendered = computed(() => this.matches().slice(0, this.maxRendered()));
  protected readonly hiddenCount = computed(() => this.matches().length - this.rendered().length);

  /** The `nullLabel` row shows only while not searching. */
  protected readonly showNullRow = computed(() => this.nullLabel() !== null && !this.term().trim());

  /** Rows the keyboard walks: [null row?, ...rendered]. */
  private readonly rows = computed<(SelectOption<Value> | null)[]>(() => [...(this.showNullRow() ? [null] : []), ...this.rendered()]);

  protected readonly selected = computed(() => {
    const v = this.current();
    if (v === null || v === undefined || v === '') return null;
    return this.options().find((o) => String(o.value) === String(v)) ?? null;
  });

  protected readonly hasValue = computed(() => {
    const v = this.current();
    return v !== null && v !== undefined && v !== '';
  });

  protected readonly showInvalid = computed(() => {
    if (this.invalid()) return true;
    this.current(); // re-evaluate as the value changes
    const c = this.ngControl?.control;
    return !!c && c.invalid && (c.touched || c.dirty);
  });

  protected rowIndex(option: SelectOption<Value>, i: number): number {
    return this.showNullRow() ? i + 1 : i;
  }

  protected isSelected(option: SelectOption<Value> | null): boolean {
    return option === null ? !this.hasValue() : String(option.value) === String(this.current());
  }

  protected optionId(index: number): string {
    return `${this.uid}-opt-${index}`;
  }

  // ─────────── ControlValueAccessor ───────────

  writeValue(value: Value | null): void {
    this.current.set(value ?? null);
  }

  registerOnChange(fn: (v: Value | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.cvaDisabled.set(disabled);
  }

  // ─────────── open / close ───────────

  protected toggle(): void {
    this.isOpen() ? this.close() : this.open();
  }

  open(): void {
    if (this.isDisabled() || this.isOpen()) return;
    this.term.set('');
    this.isOpen.set(true);
    const rows = this.rows();
    const sel = rows.findIndex((r) => this.isSelected(r));
    this.activeIndex.set(Math.max(0, sel));
    this.attachListeners();
    queueMicrotask(() => (this.showSearch() ? this.searchBox()?.nativeElement : this.list()?.nativeElement)?.focus());
  }

  close(refocus = false): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    this.detachListeners();
    this.onTouched();
    if (refocus) this.trigger().nativeElement.focus();
  }

  // ─────────── selection ───────────

  protected pick(option: SelectOption<Value> | null): void {
    if (option?.disabled) return;
    this.commit(option ? option.value : null);
    this.close(true);
  }

  protected clear(event: Event): void {
    event.stopPropagation();
    if (this.isDisabled()) return;
    this.commit(null);
  }

  private commit(value: Value | null): void {
    const unchanged = value === null ? !this.hasValue() : this.hasValue() && String(value) === String(this.current());
    if (unchanged) return;
    this.current.set(value);
    this.onChange(value);
    this.valueChange.emit(value);
  }

  // ─────────── keyboard ───────────

  protected onTriggerKeydown(event: KeyboardEvent): void {
    if (this.isOpen()) return this.onPanelKeydown(event);
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      this.open();
    }
  }

  protected onPanelKeydown(event: KeyboardEvent): void {
    const last = this.rows().length - 1;
    const move = (to: number) => {
      event.preventDefault();
      this.activeIndex.set(Math.max(0, Math.min(last, to)));
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(this.activeIndex() + 1);
      case 'ArrowUp':
        return move(this.activeIndex() - 1);
      case 'PageDown':
        return move(this.activeIndex() + 8);
      case 'PageUp':
        return move(this.activeIndex() - 8);
      case 'Home':
        if (!this.showSearch()) return move(0);
        return;
      case 'End':
        if (!this.showSearch()) return move(last);
        return;
      case 'Enter': {
        event.preventDefault();
        const row = this.rows()[this.activeIndex()];
        if (row !== undefined) this.pick(row);
        return;
      }
      case 'Escape':
        event.preventDefault();
        event.stopPropagation(); // don't close a surrounding modal
        return this.close(true);
      case 'Tab':
        return this.close();
      default:
        if (!this.showSearch()) this.typeAhead(event);
    }
  }

  /** Without a search box, typing jumps to the first label starting with the typed letters. */
  private typeAhead(event: KeyboardEvent): void {
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
    const now = Date.now();
    this.typeahead = { text: (now - this.typeahead.at < 700 ? this.typeahead.text : '') + event.key.toLowerCase(), at: now };
    const rows = this.rows();
    const i = rows.findIndex((r) => r !== null && r.label.toLowerCase().startsWith(this.typeahead.text));
    if (i >= 0) this.activeIndex.set(i);
  }

  protected onSearch(value: string): void {
    this.term.set(value);
    this.activeIndex.set(0);
  }

  // ─────────── placement ───────────

  /** Fixed position under (or above) the trigger, aligned to its inline-start edge. */
  private place(): void {
    if (!this.isOpen()) return;
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const width = Math.min(Math.max(rect.width, PANEL_MIN_WIDTH), vw - 16);
    const rtl = getComputedStyle(this.host.nativeElement).direction === 'rtl';
    let left = rtl ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, vw - width - 8));
    const below = vh - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const up = below < Math.min(PANEL_MAX_HEIGHT, 240) && above > below;
    const maxHeight = Math.min(PANEL_MAX_HEIGHT, up ? above : below);
    this.placement.set(up ? { bottom: vh - rect.top + GAP, left, width, maxHeight } : { top: rect.bottom + GAP, left, width, maxHeight });
  }

  private readonly onDocumentPointer = (event: Event) => {
    const target = event.target as Node;
    if (this.host.nativeElement.contains(target) || this.panel()?.nativeElement.contains(target)) return;
    this.close();
  };

  private attachListeners(): void {
    document.addEventListener('pointerdown', this.onDocumentPointer, true);
    window.addEventListener('resize', this.reposition);
    window.addEventListener('scroll', this.reposition, true);
  }

  private detachListeners(): void {
    document.removeEventListener('pointerdown', this.onDocumentPointer, true);
    window.removeEventListener('resize', this.reposition);
    window.removeEventListener('scroll', this.reposition, true);
  }
}
