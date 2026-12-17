import { Injectable, inject } from '@angular/core';
import { firstValueFrom, map } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { DialogService } from '../../core/services/dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { withInlineHandling } from '../../core/http/http-context.tokens';
import { ApiError } from '../../core/models/api-response.model';
import { apiErrorToMessage } from '../../core/utils/api-error.util';
import { BusySet } from '../../core/utils/busy-set';

/** Whose account — the path segment of `DELETE /admin/{owner}/{id}`. */
export type AccountOwner = 'clients' | 'specialists' | 'drivers';

/** What deleting does (backend contract, section 6). */
const OWNER_META: Record<AccountOwner, { one: string; effect: string }> = {
  clients: {
    one: 'العميل',
    effect: 'لن يتمكن من استخدام التطبيق، وستُلغى كل حجوزاته المفتوحة (بانتظار التأكيد أو المؤكدة) تلقائيًا ويُبلَّغ الفني بذلك.',
  },
  specialists: {
    one: 'الفني',
    effect: 'لن يظهر للعملاء، وستُلغى كل حجوزاته المفتوحة (بانتظار التأكيد أو المؤكدة) تلقائيًا ويُبلَّغ العملاء بذلك.',
  },
  drivers: {
    one: 'السائق',
    effect:
      'لن يستقبل رحلات جديدة. جلسات العملاء التي كان سيوصّل الفني إليها لن تُلغى، بل تنتظر سائقًا آخر، أما الحجوزات التي طلبها السائق لنفسه فستُلغى.',
  },
};

/**
 * Account deletion (confirmed) for the client / technician / driver pages.
 * The backend soft-deletes (answers 204) and cancels open bookings itself;
 * it refuses only while a trip is in progress (409), whose `message` is
 * shown as-is.
 */
@Injectable({ providedIn: 'root' })
export class AccountDeleteService {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly busySet = new BusySet();

  readonly busy = this.busySet.ids;

  /** Resolves `true` once deleted; `false` when cancelled or failed. */
  async remove(owner: AccountOwner, id: string, name: string): Promise<boolean> {
    const meta = OWNER_META[owner];
    const ok = await this.dialog.confirm({
      title: `حذف ${meta.one}`,
      message: `سيتم حذف حساب "${name}" من التطبيق. ${meta.effect} لا يمكن استرجاع الحساب بعد الحذف.`,
      confirmText: 'حذف الحساب',
      type: 'danger',
    });
    if (!ok || this.busySet.has(id)) return false;
    const request = this.api.delete<unknown>(`admin/${owner}/${id}`, { context: withInlineHandling() }).pipe(map(() => undefined));
    try {
      await firstValueFrom(this.busySet.track(id, request), { defaultValue: undefined });
      this.toast.success(`تم حذف "${name}"`);
      return true;
    } catch (err) {
      this.toast.error(apiErrorToMessage(err as ApiError, `تعذّر حذف ${meta.one}`), { title: `"${name}"` });
      return false;
    }
  }
}
