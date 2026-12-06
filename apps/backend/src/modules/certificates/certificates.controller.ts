import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ExtraDomainDto } from './certificates.dto.js';
import { CertificatesService } from './certificates.service.js';

/** Let's Encrypt certificates (requested and renewed by the engine) */
@Controller('certificates')
export class CertificatesController {
  constructor(private readonly _certs: CertificatesService) {}

  /** Every domain that needs a certificate, every certificate present, extra domains */
  @Get()
  list() {
    return this._certs.list();
  }

  /** Renews due certificates now (runs in the background) */
  @Post('renew')
  @HttpCode(202)
  async renew() {
    await this._certs.renewAll();
    return { started: true };
  }

  /** A certificate for a domain used by a hand-written or raw config */
  @Post('domains')
  addDomain(@Body() dto: ExtraDomainDto) {
    return this._certs.addDomain(dto.domain);
  }

  @Delete('domains/:domain')
  @HttpCode(204)
  removeDomain(@Param('domain') domain: string) {
    return this._certs.removeDomain(domain);
  }

  /** Subject, issuer, key, fingerprint... of one certificate */
  @Get(':name')
  details(@Param('name') name: string) {
    return this._certs.details(name);
  }

  /** Requests a certificate now, even if one failed recently (runs in the background) */
  @Post(':domain/issue')
  @HttpCode(202)
  async issue(@Param('domain') domain: string) {
    await this._certs.issue(domain);
    return { started: true };
  }

  /** Replaces a valid certificate now (runs in the background) */
  @Post(':domain/reissue')
  @HttpCode(202)
  async reissue(@Param('domain') domain: string) {
    await this._certs.reissue(domain);
    return { started: true };
  }

  /** Revokes the certificate at the CA, then deletes it */
  @Post(':name/revoke')
  @HttpCode(204)
  revoke(@Param('name') name: string) {
    return this._certs.revoke(name);
  }

  @Delete(':name')
  @HttpCode(204)
  delete(@Param('name') name: string) {
    return this._certs.delete(name);
  }
}
