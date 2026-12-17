import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { AvatarComponent } from '../../../../shared/components/avatar/avatar.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { matchFieldsValidator, phoneValidator, strongPasswordValidator } from '../../../../shared/validators/form-validation.util';
import { AuthService } from '../../../../core/auth/services/auth.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage, apiFieldErrors } from '../../../../core/utils/api-error.util';
import { AdminAccountApi, AdminProfile } from '../../admin-account.api';

const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** The signed-in admin's profile (`/admin/account/me|profile`) and password change. */
@Component({
  selector: 'app-admin-profile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ReactiveFormsModule, IconComponent, AvatarComponent, FormErrorComponent, ...FORMAT_PIPES],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.scss',
})
export class AdminProfileComponent {
  private readonly api = inject(AdminAccountApi);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal<string | null>(null);
  protected readonly profile = signal<AdminProfile | null>(null);

  // ── profile form ──
  protected readonly saving = signal(false);
  protected readonly profileError = signal<string | null>(null);
  protected readonly profileFields = signal<Record<string, string>>({});
  protected readonly photo = signal<File | null>(null);
  protected readonly photoPreview = signal<string | null>(null);
  protected readonly removePhoto = signal(false);
  protected readonly form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(80)]],
    phone: ['', [phoneValidator()]],
  });
  protected readonly shownPhoto = computed(() => this.photoPreview() ?? (this.removePhoto() ? null : (this.profile()?.photoUrl ?? null)));
  protected readonly photoDirty = computed(() => !!this.photo() || this.removePhoto());

  // ── password form ──
  protected readonly changing = signal(false);
  protected readonly passwordError = signal<string | null>(null);
  protected readonly passwordFields = signal<Record<string, string>>({});
  protected readonly pwd = this.fb.nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, strongPasswordValidator()]],
      confirmPassword: ['', Validators.required],
    },
    { validators: matchFieldsValidator('newPassword', 'confirmPassword') },
  );

  constructor() {
    this.load();
    inject(DestroyRef).onDestroy(() => this.revokePreview());
  }

  protected load(): void {
    this.state.set('loading');
    this.loadError.set(null);
    this.api
      .me()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.apply(p);
          this.state.set('ready');
        },
        error: (err: ApiError) => {
          this.loadError.set(apiErrorToMessage(err, 'تعذّر تحميل الملف الشخصي'));
          this.state.set('error');
        },
      });
  }

  protected pickPhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.toast.warning('اختر ملف صورة (JPG أو PNG)');
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      this.toast.warning('حجم الصورة يجب ألا يتجاوز 5 ميجابايت');
      return;
    }
    this.revokePreview();
    this.photo.set(file);
    this.photoPreview.set(URL.createObjectURL(file));
    this.removePhoto.set(false);
  }

  protected clearPhoto(): void {
    this.revokePreview();
    this.photo.set(null);
    this.removePhoto.set(true);
  }

  protected invalid(name: 'fullName' | 'phone'): boolean {
    const c = this.form.controls[name];
    return c.invalid && c.touched;
  }

  protected save(): void {
    if (this.saving()) return;
    this.profileError.set(null);
    this.profileFields.set({});
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.api
      .updateProfile({ fullName: v.fullName, phone: v.phone, photo: this.photo(), removePhoto: this.removePhoto() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.saving.set(false);
          this.apply(p);
          this.auth.patchUser({ name: p.fullName || v.fullName, avatar: p.photoUrl ?? '' });
          this.toast.success('تم حفظ الملف الشخصي');
        },
        error: (err: ApiError) => {
          this.saving.set(false);
          this.profileFields.set(apiFieldErrors(err));
          this.profileError.set(apiErrorToMessage(err, 'تعذّر حفظ الملف الشخصي', { withFields: false }));
        },
      });
  }

  protected changePassword(): void {
    if (this.changing()) return;
    this.passwordError.set(null);
    this.passwordFields.set({});
    if (this.pwd.invalid) {
      this.pwd.markAllAsTouched();
      return;
    }
    this.changing.set(true);
    this.api
      .changePassword(this.pwd.getRawValue(), this.auth.getRefreshToken())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.changing.set(false);
          this.pwd.reset();
          this.toast.success('تم تغيير كلمة المرور');
        },
        error: (err: ApiError) => {
          this.changing.set(false);
          const fields = apiFieldErrors(err);
          this.passwordFields.set(fields);
          const message = apiErrorToMessage(err, 'تعذّر تغيير كلمة المرور', { withFields: false });
          this.passwordError.set(Object.values(fields).includes(message) ? null : message);
        },
      });
  }

  private apply(p: AdminProfile): void {
    this.profile.set(p);
    this.revokePreview();
    this.photo.set(null);
    this.removePhoto.set(false);
    this.form.reset({ fullName: p.fullName, phone: p.phone });
  }

  private revokePreview(): void {
    const url = this.photoPreview();
    if (url) URL.revokeObjectURL(url);
    this.photoPreview.set(null);
  }
}
