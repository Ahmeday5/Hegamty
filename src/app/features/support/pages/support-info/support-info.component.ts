import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage, apiFieldErrors } from '../../../../core/utils/api-error.util';
import { mapsUrl } from '../../../accounts/account-profile';
import { SupportApi } from '../../support.api';
import { SupportInfo } from '../../support.models';

const TEXT_MAX = 200;

/**
 * The support contact card the apps show: phone, WhatsApp, e-mail, where the
 * support office is (address + optional map point) and working hours.
 * Read from `/support`, saved whole through `PUT /admin/support`.
 */
@Component({
  selector: 'app-support-info',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ReactiveFormsModule, IconComponent, FormErrorComponent],
  templateUrl: './support-info.component.html',
  styleUrl: './support-info.component.scss',
})
export class SupportInfoComponent {
  private readonly api = inject(SupportApi);
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly textMax = TEXT_MAX;
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** Backend `errors`, shown under their fields. */
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected readonly form = this.fb.nonNullable.group({
    // Backend rule: digits only, with an optional leading "+".
    phone: ['', [Validators.maxLength(30), Validators.pattern(/^\+?[0-9]*$/)]],
    whatsApp: ['', [Validators.maxLength(30), Validators.pattern(/^\+?[0-9]*$/)]],
    email: ['', [Validators.email, Validators.maxLength(120)]],
    address: ['', Validators.maxLength(TEXT_MAX)],
    workingHours: ['', Validators.maxLength(TEXT_MAX)],
    latitude: this.fb.control<number | null>(null, [Validators.min(-90), Validators.max(90)]),
    longitude: this.fb.control<number | null>(null, [Validators.min(-180), Validators.max(180)]),
  });

  protected readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** What users will see filled in the app — drives the completeness meter. */
  protected readonly completeness = computed(() => {
    const v = this.value();
    const has = (x: unknown) => typeof x === 'string' ? !!x.trim() : x !== null && x !== undefined;
    const items = [
      { label: 'رقم الهاتف', done: has(v.phone) },
      { label: 'واتساب', done: has(v.whatsApp) },
      { label: 'البريد الإلكتروني', done: has(v.email) },
      { label: 'مكان الدعم', done: has(v.address) },
      { label: 'الموقع على الخريطة', done: has(v.latitude) && has(v.longitude) },
      { label: 'مواعيد العمل', done: has(v.workingHours) },
    ];
    const done = items.filter((i) => i.done).length;
    return { items, done, total: items.length, pct: Math.round((done / items.length) * 100) };
  });

  /** Map link for the entered point, when both coordinates are valid. */
  protected readonly mapLink = computed(() => {
    const { latitude: lat, longitude: lng } = this.value();
    if (lat === null || lat === undefined || lng === null || lng === undefined || this.form.controls.latitude.invalid || this.form.controls.longitude.invalid) {
      return null;
    }
    return mapsUrl({ lat: Number(lat), lng: Number(lng) });
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.loadError.set(null);
    this.api
      .getInfo()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (info) => {
          this.reset(info);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.loadError.set(apiErrorToMessage(err, 'تعذّر تحميل بيانات الدعم'));
          this.state.set('error');
        },
      });
  }

  /** Most offices use one number for both. */
  protected copyPhoneToWhatsApp(): void {
    const phone = this.form.controls.phone.value.trim();
    if (!phone) return;
    this.form.controls.whatsApp.setValue(phone);
    this.form.controls.whatsApp.markAsDirty();
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && c.touched;
  }

  protected submit(): void {
    if (this.saving()) return;
    this.serverError.set(null);
    this.fieldErrors.set({});
    const v = this.form.getRawValue();
    // A map point needs both coordinates.
    const oneCoord = (v.latitude === null) !== (v.longitude === null);
    if (this.form.invalid || oneCoord) {
      this.form.markAllAsTouched();
      if (oneCoord) this.serverError.set('أدخل خط العرض وخط الطول معًا، أو اتركهما فارغين.');
      return;
    }

    const info: SupportInfo = {
      phone: v.phone,
      whatsApp: v.whatsApp,
      email: v.email,
      address: v.address,
      workingHours: v.workingHours,
      latitude: v.latitude === null ? null : Number(v.latitude),
      longitude: v.longitude === null ? null : Number(v.longitude),
    };

    this.saving.set(true);
    this.api
      .updateInfo(info)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.reset(saved);
          this.toast.success('تم حفظ بيانات الدعم');
        },
        error: (err: ApiError) => {
          this.saving.set(false);
          this.serverError.set(apiErrorToMessage(err, 'تعذّر حفظ بيانات الدعم', { withFields: false }));
          this.fieldErrors.set(apiFieldErrors(err));
        },
      });
  }

  private reset(info: SupportInfo): void {
    this.form.reset({ ...info });
    this.form.markAsPristine();
  }
}
