import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { SessionUser } from '../../common/dtos/session.dto.js';
import { AuditService } from '../audit/audit.service.js';
import {
  newTotpSecret,
  totpUrl,
  verifyPassword,
  verifyTotp,
} from '../auth/crypto.js';
import { QrService } from './qr.service.js';
import {
  ChangePasswordDto,
  CreateAdminDto,
  PasswordConfirmDto,
  TotpCodeDto,
} from './users.dto.js';
import { toView, UsersService } from './users.service.js';

/** Local admin accounts */
@Controller('admins')
export class AdminsController {
  constructor(
    private readonly _users: UsersService,
    private readonly _audit: AuditService,
    private readonly _cls: ClsService,
  ) {}

  @Get()
  async list() {
    return (await this._users.all()).map(toView);
  }

  @Post()
  async create(@Body() dto: CreateAdminDto) {
    const account = await this._users.create(dto.username, dto.password);
    await this._audit.log('admin.created', account.username);
    return toView(account);
  }

  /** Removes another admin (not yourself; never the last one) */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    if (this._cls.get<SessionUser>('user').id === id)
      throw new ConflictException('You cannot remove your own account');
    const account = await this._users.remove(id);
    await this._audit.log('admin.removed', account.username);
  }
}

/** The signed-in local account: password and 2-step sign-in */
@Controller('account')
export class AccountController {
  constructor(
    private readonly _users: UsersService,
    private readonly _audit: AuditService,
    private readonly _qr: QrService,
    private readonly _cls: ClsService,
  ) {}

  /** Local account of this session (SSO users have none) */
  private async account() {
    const user = this._cls.get<SessionUser>('user');
    if (user.kind !== 'local')
      throw new ForbiddenException(
        'Single sign-on accounts are managed by your identity provider',
      );
    const account = await this._users.byId(user.id);
    if (!account) throw new ForbiddenException('Account not found');
    return account;
  }

  /** New password; ends every other session of this account (the current one is renewed by the client) */
  @Post('password')
  @HttpCode(204)
  async password(@Body() dto: ChangePasswordDto) {
    const account = await this.account();
    if (!(await verifyPassword(dto.current, account.password_hash)))
      throw new ForbiddenException('Current password is wrong');
    await this._users.setPassword(account.id, dto.password);
    await this._audit.log('account.password_changed', account.username);
  }

  /**
   * Starts 2-step setup: a new secret and its QR code (confirmed by /2fa/enable).
   * Refused while 2-step sign-in is on: replacing the authenticator needs the
   * password (turn it off first).
   */
  @Post('2fa/setup')
  async setup2fa() {
    const account = await this.account();
    const secret = newTotpSecret();
    await this._users.modify(account.id, (a) => {
      if (a.totp_secret)
        throw new ConflictException(
          '2-step sign-in is already on: turn it off first',
        );
      a.totp_pending = secret;
    });
    const url = totpUrl(secret, account.username);
    return { secret, otpauth_url: url, qr_svg: await this._qr.svg(url) };
  }

  @Post('2fa/enable')
  @HttpCode(204)
  async enable2fa(@Body() dto: TotpCodeDto) {
    const account = await this.account();
    await this._users.modify(account.id, (a) => {
      // Inside the write: another setup may have replaced the secret meanwhile
      if (!a.totp_pending || !verifyTotp(a.totp_pending, dto.code))
        throw new ForbiddenException(
          'Code does not match. Check the time on your phone and try again.',
        );
      a.totp_secret = a.totp_pending;
      a.totp_pending = null;
    });
    await this._audit.log('account.2fa_enabled', account.username);
  }

  @Post('2fa/disable')
  @HttpCode(204)
  async disable2fa(@Body() dto: PasswordConfirmDto) {
    const account = await this.account();
    if (!(await verifyPassword(dto.password, account.password_hash)))
      throw new ForbiddenException('Password is wrong');
    await this._users.modify(account.id, (a) => {
      a.totp_secret = null;
      a.totp_pending = null;
    });
    await this._audit.log('account.2fa_disabled', account.username);
  }
}
