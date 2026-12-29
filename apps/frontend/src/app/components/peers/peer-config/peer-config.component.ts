import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCopy, lucideDownload } from '@ng-icons/lucide';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { PeerConfig } from '../peers.service';

/**
 * A peer's client configuration: QR code for the WireGuard app, the text,
 * copy and download. It contains the peer's private key (each view is audited).
 */
@Component({
  selector: 'app-peer-config',
  imports: [NgIcon, HlmButtonImports, HlmDialogImports],
  providers: [provideIcons({ lucideCopy, lucideDownload })],
  templateUrl: './peer-config.component.html',
  host: { class: 'grid gap-4' },
})
export class PeerConfigComponent {
  protected readonly peer = injectBrnDialogContext<PeerConfig>();
  private readonly _ref = inject(BrnDialogRef);

  /** SVG as an image (data: URL), so no markup from the server is inserted */
  protected readonly qr = `data:image/svg+xml;base64,${btoa(this.peer.qr_svg)}`;

  copy() {
    void navigator.clipboard.writeText(this.peer.conf);
    toast.success('Configuration copied');
  }

  /** <name>.conf, importable in the WireGuard app */
  download() {
    const url = URL.createObjectURL(new Blob([this.peer.conf], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.peer.name}.conf`;
    a.click();
    URL.revokeObjectURL(url);
  }

  close() {
    this._ref.close();
  }
}
