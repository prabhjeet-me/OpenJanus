import { formatDate } from '@angular/common';
import { Component, computed, inject, LOCALE_ID, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideTrash2, lucideUserPlus } from '@ng-icons/lucide';
import { toast } from '@spartan-ng/brain/sonner';
import { HlmBadgeImports } from '@hyperultima/ui/badge';
import { HlmButtonImports } from '@hyperultima/ui/button';
import { HlmCardImports } from '@hyperultima/ui/card';
import { HlmFieldImports } from '@hyperultima/ui/field';
import { HlmInputImports } from '@hyperultima/ui/input';
import { firstValueFrom } from 'rxjs';
import { AgoPipe } from '../../common/pipes/ago.pipe';
import { AuthService } from '../../common/services/auth/auth.service';
import { ConfirmService } from '../../common/services/confirm/confirm.service';
import { PageHeaderComponent } from '../page-header/page-header.component';
import { Admin, SettingsService, TotpSetup } from './settings.service';
import { DataTableColumn, HlmDataTableImports } from '@hyperultima/ui/data-table';

/** Own password and 2-step sign-in; other local admins */
@Component({
  selector: 'app-settings',
  imports: [
    HlmDataTableImports,
    ReactiveFormsModule,
    NgIcon,
    AgoPipe,
    PageHeaderComponent,
    HlmBadgeImports,
    HlmButtonImports,
    HlmCardImports,
    HlmFieldImports,
    HlmInputImports,
  ],
  providers: [provideIcons({ lucideUserPlus, lucideTrash2 })],
  templateUrl: './settings.component.html',
})
export class SettingsComponent implements OnInit {
  private readonly _service = inject(SettingsService);
  private readonly _confirm = inject(ConfirmService);
  protected readonly auth = inject(AuthService);
  protected readonly local = computed(() => this.auth.me()?.kind === 'local');
  protected readonly admins = signal<Admin[]>([]);
  /** Columns of the admin table */
  protected readonly adminColumns: DataTableColumn<Admin>[] = [
    { key: 'username', header: 'Username', sortable: true },
    { key: 'totp', header: '2-step' },
    { key: 'last_login_at', header: 'Last sign-in', hideBelow: 'sm' },
    {
      key: 'created_at',
      header: 'Added',
      value: (a) => formatDate(a.created_at, 'mediumDate', this._locale),
      hideBelow: 'md',
    },
    { key: 'actions', header: '', align: 'end', class: 'w-16' },
  ];
  private readonly _locale = inject(LOCALE_ID);
  protected readonly totp = signal<TotpSetup | null>(null);
  protected readonly totpQr = computed(() => {
    const svg = this.totp()?.qr_svg;
    return svg ? `data:image/svg+xml;base64,${btoa(svg)}` : null;
  });

  protected readonly passwordForm = new FormGroup({
    current: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(12)],
    }),
  });
  protected readonly codeForm = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{6}$/)],
    }),
  });
  protected readonly disableForm = new FormGroup({
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly adminForm = new FormGroup({
    username: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-z0-9][a-z0-9._-]{2,31}$/)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(12)],
    }),
  });

  async ngOnInit() {
    this.admins.set(await firstValueFrom(this._service.admins()));
  }

  /** Other sessions end; this one is signed out too, so sign in again */
  async changePassword() {
    if (this.passwordForm.invalid) return this.passwordForm.markAllAsTouched();
    const { current, password } = this.passwordForm.getRawValue();
    await firstValueFrom(this._service.changePassword(current, password));
    toast.success('Password changed', { description: 'Sign in again with the new password.' });
    await this.auth.logout();
  }

  async startTotp() {
    this.totp.set(await firstValueFrom(this._service.setup2fa()));
  }

  async enableTotp() {
    if (this.codeForm.invalid) return this.codeForm.markAllAsTouched();
    await firstValueFrom(this._service.enable2fa(this.codeForm.getRawValue().code));
    this.totp.set(null);
    this.codeForm.reset();
    toast.success('2-step sign-in is on');
    await this.auth.load();
  }

  async disableTotp() {
    if (this.disableForm.invalid) return this.disableForm.markAllAsTouched();
    await firstValueFrom(this._service.disable2fa(this.disableForm.getRawValue().password));
    this.disableForm.reset();
    toast.success('2-step sign-in is off');
    await this.auth.load();
  }

  async addAdmin() {
    if (this.adminForm.invalid) return this.adminForm.markAllAsTouched();
    const { username, password } = this.adminForm.getRawValue();
    await firstValueFrom(this._service.addAdmin(username, password));
    this.adminForm.reset();
    toast.success(`${username} can now sign in`);
    await this.ngOnInit();
  }

  async removeAdmin(admin: Admin) {
    const ok = await this._confirm.ask({
      title: `Remove ${admin.username}?`,
      description: 'Their sessions end at once.',
      action: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    await firstValueFrom(this._service.removeAdmin(admin.id));
    toast.success(`${admin.username} removed`);
    await this.ngOnInit();
  }
}
