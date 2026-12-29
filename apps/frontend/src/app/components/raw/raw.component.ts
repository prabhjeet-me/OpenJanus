import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus, lucideTrash2, lucideTriangleAlert } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { firstValueFrom } from 'rxjs';
import { ConfirmService } from '../../common/services/confirm/confirm.service';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { RawFile, RawKind, RawService } from './raw.service';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';

/** What a new http file starts with */
const TEMPLATE = `server {
  listen 443 ssl;
  http2 on;
  server_name example.com;

  ssl_certificate /var/lib/openjanus/certs/example.com/fullchain.pem;
  ssl_certificate_key /var/lib/openjanus/certs/example.com/privkey.pem;

  include /usr/local/openjanus/presets/common.conf;

  location / {
    include /usr/local/openjanus/presets/proxy.conf;
    proxy_pass http://app:3000;
  }
}
`;

/**
 * Raw nginx files for anything the site form can't express. The operator
 * must allow them (ADMIN_RAW_CONFIG=true): nginx runs them as root. A file
 * that fails `nginx -t` is skipped and the rest keeps working.
 */
@Component({
  selector: 'app-raw',
  imports: [
    HlmSkeletonImports,
    ReactiveFormsModule,
    NgIcon,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmFieldImports,
    HlmInputImports,
    HlmSelectImports,
    HlmTextareaImports,
  ],
  providers: [provideIcons({ lucidePlus, lucideTrash2, lucideTriangleAlert })],
  templateUrl: './raw.component.html',
})
export class RawComponent implements OnInit {
  private readonly _service = inject(RawService);
  private readonly _confirm = inject(ConfirmService);
  protected readonly enabled = signal<boolean | null>(null);
  protected readonly files = signal<RawFile[]>([]);
  /** The file in the editor; null = a new one */
  protected readonly current = signal<RawFile | null>(null);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  readonly kindLabel = (k: RawKind) => (k === 'conf' ? 'http (server blocks)' : 'stream (TCP/UDP)');

  protected readonly form = new FormGroup({
    kind: new FormControl<RawKind>('conf', { nonNullable: true }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-z0-9][a-z0-9_-]{0,47}$/)],
    }),
    content: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(65536)],
    }),
  });

  async ngOnInit() {
    const data = await firstValueFrom(this._service.list());
    this.enabled.set(data.enabled);
    this.files.set(data.files);
  }

  protected open(file?: RawFile) {
    this.current.set(file ?? null);
    this.form.reset({
      kind: file?.kind ?? 'conf',
      name: file?.name ?? '',
      content: file?.content ?? TEMPLATE,
    });
    if (file) {
      this.form.controls.kind.disable();
      this.form.controls.name.disable();
    } else {
      this.form.controls.kind.enable();
      this.form.controls.name.enable();
    }
    this.editing.set(true);
  }

  async save() {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const { kind, name, content } = this.form.getRawValue();
    this.saving.set(true);
    try {
      const file = await firstValueFrom(this._service.save(kind, name, content));
      this.current.set(file);
      this.form.controls.kind.disable();
      this.form.controls.name.disable();
      if (file.applied) toast.success(`${kind}/${name} is live`);
      else
        toast.error(`${kind}/${name} was skipped by nginx`, {
          description: file.error ?? undefined,
        });
      await this.ngOnInit();
    } finally {
      this.saving.set(false);
    }
  }

  async remove(file: RawFile) {
    const ok = await this._confirm.ask({
      title: `Delete ${file.kind}/${file.name}?`,
      description: 'nginx stops using it right away.',
      action: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await firstValueFrom(this._service.remove(file.kind, file.name));
    toast.success(`${file.kind}/${file.name} deleted`);
    if (this.current()?.name === file.name && this.current()?.kind === file.kind)
      this.editing.set(false);
    await this.ngOnInit();
  }
}
