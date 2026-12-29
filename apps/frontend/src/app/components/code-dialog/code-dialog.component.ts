import { Component } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCopy } from '@ng-icons/lucide';
import { injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';

export interface CodeDialogContext {
  title: string;
  description?: string;
  /** Shown as monospace text */
  text?: string;
  /** Shown as a label / value list */
  rows?: [string, string][];
}

/** Read-only text (nginx configuration) or details (a certificate) with a copy button */
@Component({
  selector: 'app-code-dialog',
  imports: [NgIcon, HlmButtonImports, HlmDialogImports],
  providers: [provideIcons({ lucideCopy })],
  templateUrl: './code-dialog.component.html',
  host: { class: 'grid gap-4 min-w-0' },
})
export class CodeDialogComponent {
  protected readonly ctx = injectBrnDialogContext<CodeDialogContext>();

  copy() {
    const text = this.ctx.text ?? (this.ctx.rows ?? []).map(([k, v]) => `${k}: ${v}`).join('\n');
    void navigator.clipboard.writeText(text);
    toast.success('Copied');
  }
}
