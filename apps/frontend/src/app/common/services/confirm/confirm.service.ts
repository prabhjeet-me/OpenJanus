import { inject, Service } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialogComponent } from '../../../components/confirm-dialog/confirm-dialog.component';

export interface ConfirmOptions {
  title: string;
  description: string;
  /** Highlighted note, e.g. how many devices are affected (TODO 6) */
  warning?: string;
  action?: string;
  destructive?: boolean;
}

/** Promise based confirmation dialog */
@Service()
export class ConfirmService {
  private readonly _dialog = inject(HlmDialogService);

  async ask(options: ConfirmOptions): Promise<boolean> {
    const ref = this._dialog.open<boolean, ConfirmOptions>(ConfirmDialogComponent, {
      context: options,
      contentClass: 'sm:max-w-md',
    });
    return (await firstValueFrom(ref.closed$)) === true;
  }
}
