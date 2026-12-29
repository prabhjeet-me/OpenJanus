import { Component, inject } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideTriangleAlert } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import type { ConfirmOptions } from '../../common/services/confirm/confirm.service';

@Component({
  selector: 'app-confirm-dialog',
  imports: [NgIcon, HlmButtonImports, HlmDialogImports],
  providers: [provideIcons({ lucideTriangleAlert })],
  templateUrl: './confirm-dialog.component.html',
  // The dialog spaces its direct children; this component is one child, so
  // space header, warning and actions the same way
  host: { class: 'grid gap-4' },
})
export class ConfirmDialogComponent {
  protected readonly ctx = injectBrnDialogContext<ConfirmOptions>();
  private readonly _ref = inject<BrnDialogRef<boolean>>(BrnDialogRef);

  close(result: boolean) {
    this._ref.close(result);
  }
}
