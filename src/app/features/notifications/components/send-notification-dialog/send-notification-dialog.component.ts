import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, debounceTime, of, switchMap } from 'rxjs';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { FORMAT_PIPES } from '../../../../shared/pipes/format.pipes';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { CountriesStore } from '../../../countries/countries.store';
import { CountryScopeService } from '../../../countries/country-scope.service';
import { NotificationsApi } from '../../notifications.api';
import { AUDIENCE_META, NotificationAudience, RECIPIENT_META, RecipientType, SendResult } from '../../notifications.models';

const TITLE_MAX = 100;
const BODY_MAX = 500;

type BroadcastAudience = Exclude<NotificationAudience, 'Users'>;

/** One account to notify (from its profile page). */
export interface NotificationRecipient {
  type: RecipientType;
  id: string;
  name: string;
}

/**
 * Sends an in-app + push notification (`POST /admin/notifications/send`).
 *
 * - With `recipient`: to that one account (`audience: Users`).
 * - Without: to an audience (all clients / technicians / drivers / everyone),
 *   optionally narrowed to a country and governorate, with a live
 *   recipients count from `/admin/notifications/audience-count`.
 */
@Component({
  selector: 'app-send-notification-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ModalComponent, FormErrorComponent, IconComponent, ...FORMAT_PIPES],
  templateUrl: './send-notification-dialog.component.html',
  styleUrl: './send-notification-dialog.component.scss',
})
export class SendNotificationDialogComponent {
  readonly open = input.required<boolean>();
  readonly recipient = input<NotificationRecipient | null>(null);
  readonly closed = output<void>();
  readonly sent = output<SendResult>();

  private readonly fb = inject(FormBuilder);
  private readonly api = inject(NotificationsApi);
  private readonly toast = inject(ToastService);
  private readonly countries = inject(CountriesStore);
  private readonly scope = inject(CountryScopeService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly titleMax = TITLE_MAX;
  protected readonly bodyMax = BODY_MAX;
  protected readonly audiences = Object.keys(AUDIENCE_META) as BroadcastAudience[];
  protected readonly audienceMeta = AUDIENCE_META;
  protected readonly recipientMeta = RECIPIENT_META;
  protected readonly countryList = this.countries.all;

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    audience: this.fb.nonNullable.control<BroadcastAudience>('AllClients'),
    countryId: [''],
    governorateId: [''],
    title: ['', [Validators.required, Validators.maxLength(TITLE_MAX)]],
    body: ['', [Validators.required, Validators.maxLength(BODY_MAX)]],
  });

  protected readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly modalTitle = computed(() => {
    const r = this.recipient();
    return r ? `إرسال إشعار إلى ${r.name}` : 'إرسال إشعار';
  });
  protected readonly governorates = computed(() => this.countries.all().find((c) => c.id === this.value().countryId)?.governorates ?? []);

  /** Live recipients count for audience mode; `null` while loading / unknown. */
  protected readonly audienceCount = toSignal(
    toObservable(computed(() => (this.open() && !this.recipient() ? { ...this.value() } : null))).pipe(
      debounceTime(300),
      switchMap((v) =>
        v ? this.api.audienceCount(v.audience ?? 'AllClients', v.countryId || null, v.governorateId || null).pipe(catchError(() => of(null))) : of(null),
      ),
    ),
    { initialValue: null },
  );

  constructor() {
    effect(
      () => {
        if (!this.open()) return;
        untracked(() => {
          this.saving.set(false);
          this.serverError.set(null);
          this.form.reset({ audience: 'AllClients', countryId: this.scope.country()?.id ?? '', governorateId: '', title: '', body: '' });
        });
      },
      { allowSignalWrites: true },
    );
    // A governorate belongs to one country.
    this.form.controls.countryId.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.form.controls.governorateId.setValue(''));
  }

  protected invalid(name: 'title' | 'body'): boolean {
    const c = this.form.controls[name];
    return c.invalid && c.touched;
  }

  protected close(): void {
    if (!this.saving()) this.closed.emit();
  }

  protected submit(): void {
    if (this.saving()) return;
    this.serverError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const r = this.recipient();
    this.saving.set(true);
    this.api
      .send({
        audience: r ? 'Users' : v.audience,
        recipientType: r?.type ?? null,
        recipientIds: r ? [r.id] : [],
        countryId: r ? null : v.countryId || null,
        governorateId: r ? null : v.governorateId || null,
        title: v.title,
        body: v.body,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          this.toast.success(r ? `تم إرسال الإشعار إلى ${r.name}` : `جارٍ إرسال الإشعار إلى ${res.recipientsCount} مستلم`);
          this.sent.emit(res);
          this.closed.emit();
        },
        error: (err: ApiError) => {
          this.saving.set(false);
          this.serverError.set(apiErrorToMessage(err, 'تعذّر إرسال الإشعار'));
        },
      });
  }
}
