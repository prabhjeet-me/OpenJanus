import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { firstValueFrom } from 'rxjs';
import { AuthConfig, AuthService } from '../../common/services/auth/auth.service';

/**
 * Sign-in: password (+ 2-step code when the account has one) or single
 * sign-on. Before the first account exists it shows first-run setup, which
 * needs the token printed in the container log.
 */
@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    HlmButtonImports,
    HlmCardImports,
    HlmFieldImports,
    HlmInputImports,
  ],
  templateUrl: './login.component.html',
  host: { class: 'flex min-h-screen flex-col items-center justify-center p-4' },
})
export class LoginComponent implements OnInit {
  private readonly _auth = inject(AuthService);
  private readonly _router = inject(Router);

  /** ?error= from single sign-on or an ended session */
  readonly error = input<string>();

  protected readonly config = signal<AuthConfig | null>(null);
  protected readonly step = signal<'password' | 'code'>('password');
  protected readonly busy = signal(false);
  protected readonly ssoUrl = this._auth.ssoUrl();

  protected readonly form = new FormGroup({
    username: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    code: new FormControl('', { nonNullable: true, validators: [Validators.pattern(/^\d{6}$/)] }),
  });

  protected readonly setupForm = new FormGroup({
    token: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    username: new FormControl('admin', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-z0-9][a-z0-9._-]{2,31}$/)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(12)],
    }),
  });

  async ngOnInit() {
    this.config.set(await firstValueFrom(this._auth.config()));
  }

  /** Password first; a second submit sends the 2-step code */
  async login() {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const { username, password, code } = this.form.getRawValue();
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this._auth.login(username, password, this.step() === 'code' ? code : undefined),
      );
      if (res.totp_required) {
        this.step.set('code');
        return;
      }
      await this.enter();
    } finally {
      this.busy.set(false);
    }
  }

  async setup() {
    if (this.setupForm.invalid) return this.setupForm.markAllAsTouched();
    const { token, username, password } = this.setupForm.getRawValue();
    this.busy.set(true);
    try {
      await firstValueFrom(this._auth.setup(token.trim(), username, password));
      await this.enter();
    } finally {
      this.busy.set(false);
    }
  }

  private async enter() {
    await this._auth.load();
    await this._router.navigateByUrl('/');
  }
}
