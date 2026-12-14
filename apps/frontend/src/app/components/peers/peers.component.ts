import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCopy,
  lucideKeyRound,
  lucidePlus,
  lucideQrCode,
  lucideTrash2,
  lucideWaypoints,
} from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@hyperultima/ui/badge';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmCardImports } from '@hyperultima/ui/card';
import { HlmDialogImports, HlmDialogService } from '@hyperultima/ui/dialog';
import { HlmEmptyImports } from '@hyperultima/ui/empty';
import { HlmFieldImports } from '@hyperultima/ui/field';
import { HlmInputImports } from '@hyperultima/ui/input';
import { HlmSwitchImports } from '@hyperultima/ui/switch';
import { HlmTooltipImports } from '@hyperultima/ui/tooltip';
import { firstValueFrom } from 'rxjs';
import { PeerStatus, VpnStatus } from '../../common/dtos/status.dto';
import { AgoPipe } from '../../common/pipes/ago.pipe';
import { BytesPipe } from '../../common/pipes/bytes.pipe';
import { ConfirmService } from '../../common/services/confirm/confirm.service';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { PeerConfigComponent } from './peer-config/peer-config.component';
import { PeerConfig, PeersService } from './peers.service';
import { DataTableColumn, HlmDataTableImports } from '@hyperultima/ui/data-table';
import { HlmButtonGroupImports } from '@hyperultima/ui/button-group';
import { HlmSkeletonImports } from '@hyperultima/ui/skeleton';

/** WireGuard: server settings and peers (WG_PEERS read-only, UI peers editable) */
@Component({
  selector: 'app-peers',
  imports: [
    HlmSkeletonImports,
    HlmButtonGroupImports,
    HlmDataTableImports,
    ReactiveFormsModule,
    NgIcon,
    AgoPipe,
    BytesPipe,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmDialogImports,
    HlmEmptyImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSwitchImports,
    HlmTooltipImports,
  ],
  providers: [
    provideIcons({
      lucidePlus,
      lucideQrCode,
      lucideTrash2,
      lucideKeyRound,
      lucideCopy,
      lucideWaypoints,
    }),
  ],
  templateUrl: './peers.component.html',
})
export class PeersComponent implements OnInit {
  private readonly _service = inject(PeersService);
  private readonly _dialog = inject(HlmDialogService);
  private readonly _confirm = inject(ConfirmService);
  protected readonly vpn = signal<VpnStatus | null>(null);
  /** Columns of the peer table */
  protected readonly columns: DataTableColumn<PeerStatus>[] = [
    { key: 'peer', header: 'Peer', value: (p) => p.name, sortable: true },
    { key: 'status', header: 'Status' },
    { key: 'handshake', header: 'Last handshake', hideBelow: 'md' },
    { key: 'traffic', header: 'Traffic', hideBelow: 'lg', class: 'text-xs' },
    { key: 'enabled', header: 'On' },
    { key: 'actions', header: '', align: 'end', class: 'w-32 whitespace-nowrap' },
  ];
  protected readonly off = signal(false);
  protected readonly adding = signal(false);
  protected readonly saving = signal(false);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/)],
    }),
    ip: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^10\.13\.13\.(25[0-4]|2[0-4]\d|1\d\d|[1-9]\d|[2-9])$/)],
    }),
    note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
  });

  async ngOnInit() {
    try {
      this.vpn.set(await firstValueFrom(this._service.vpn()));
    } catch {
      this.off.set(true);
    }
  }

  /** Handshake in the last 3 minutes */
  protected online(p: PeerStatus) {
    return !!p.latest_handshake && Date.now() - new Date(p.latest_handshake).getTime() < 180_000;
  }

  async add() {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const { name, ip, note } = this.form.getRawValue();
    this.saving.set(true);
    try {
      const peer = await firstValueFrom(
        this._service.create(name, ip || undefined, note.trim() || undefined),
      );
      this.adding.set(false);
      this.form.reset();
      toast.success(`${peer.name} added (${peer.ip})`);
      await this.ngOnInit();
      await this.showConfig(peer);
    } finally {
      this.saving.set(false);
    }
  }

  async toggle(p: PeerStatus, enabled: boolean) {
    await firstValueFrom(this._service.update(p.name, { enabled }));
    toast.success(`${p.name} ${enabled ? 'enabled' : 'disabled'}`);
    await this.ngOnInit();
  }

  async remove(p: PeerStatus) {
    const ok = await this._confirm.ask({
      title: `Revoke ${p.name}?`,
      description:
        'The device is disconnected now and its keys are deleted. Adding it again creates new keys.',
      action: 'Revoke',
      destructive: true,
    });
    if (!ok) return;
    await firstValueFrom(this._service.remove(p.name));
    toast.success(`${p.name} revoked`);
    await this.ngOnInit();
  }

  /** New keys for one peer, then its new config */
  async rotate(p: PeerStatus) {
    const ok = await this._confirm.ask({
      title: `New keys for ${p.name}?`,
      description:
        'The device is disconnected until it imports its new configuration (shown next).',
      action: 'Rotate keys',
      destructive: true,
    });
    if (!ok) return;
    await firstValueFrom(this._service.rotate(p.name));
    toast.success(`New keys for ${p.name}`);
    await this.ngOnInit();
    await this.showConfig(p);
  }

  /** New server keys: every device must import its config again */
  async rotateServerKey() {
    const count = this.vpn()?.peers.length ?? 0;
    const ok = await this._confirm.ask({
      title: 'New server keys?',
      description: 'Use this when the server key may have leaked.',
      warning: `All ${count} device(s) disconnect until each imports its new configuration.`,
      action: 'Rotate server keys',
      destructive: true,
    });
    if (!ok) return;
    this.vpn.set(await firstValueFrom(this._service.rotateServerKey()));
    toast.success('Server keys rotated', {
      description: 'Share each device its new configuration.',
    });
  }

  async showConfig(p: PeerStatus) {
    const config = await firstValueFrom(this._service.config(p.name));
    this._dialog.open<void, PeerConfig>(PeerConfigComponent, {
      context: config,
      contentClass: 'sm:max-w-2xl',
    });
  }

  copyKey(key: string) {
    void navigator.clipboard.writeText(key);
    toast.success('Public key copied');
  }
}
