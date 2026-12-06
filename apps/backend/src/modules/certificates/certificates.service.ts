import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';
import { DOMAIN_RE } from '../sites/sites.dto.js';
import { CERT_NAME_RE, CertificatesState } from './certificates.dto.js';

/** Certificate actions and extra domains (state/certificates.json); certbot runs in the engine */
@Injectable()
export class CertificatesService {
  constructor(
    private readonly _state: StateService,
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  private get file() {
    return this._state.path('state', 'certificates.json');
  }

  /** Every domain that needs a certificate, every certificate present, and the extra domains */
  async list() {
    const [status, state] = await Promise.all([
      this._engine.json<object>(['certs', 'list']),
      this._state.read<CertificatesState>(this.file, { domains: [] }),
    ]);
    return { ...status, extra: state.domains };
  }

  details(name: string) {
    return this._engine.certificate(this.checkName(name));
  }

  /** Requests a certificate now, even if one failed recently (runs in the background) */
  async issue(domain: string) {
    await this._engine.ensureCertificates(this.checkDomain(domain));
    await this._audit.log('certificate.requested', domain);
  }

  /** A new certificate even though the current one is valid (new key, new key type) */
  async reissue(domain: string) {
    await this._engine.reissueCertificate(this.checkDomain(domain));
    await this._audit.log('certificate.reissued', domain);
  }

  async renewAll() {
    await this._engine.renewCertificates();
    await this._audit.log('certificate.renew_started', null);
  }

  async delete(name: string) {
    await this._engine.deleteCertificate(this.checkName(name));
    await this._audit.log('certificate.deleted', name);
  }

  async revoke(name: string) {
    await this._engine.revokeCertificate(this.checkName(name));
    await this._audit.log('certificate.revoked', name);
  }

  /** A certificate for a domain no site uses (a hand-written or raw config does) */
  async addDomain(domain: string) {
    const status = await this._engine.status();
    const known = status.certificates.domains.find((d) => d.domain === domain);
    if (known)
      throw new ConflictException(
        `${domain} already gets a certificate (${known.source})`,
      );
    await this._state.update<CertificatesState, void>(
      this.file,
      { domains: [] },
      (s) => [{ domains: [...new Set([...s.domains, domain])] }, undefined],
    );
    await this._audit.log('certificate.domain_added', domain);
    await this._engine.apply();
    await this._engine.ensureCertificates();
    return this.list();
  }

  /** Stops requesting a certificate for an extra domain (the certificate itself stays until deleted) */
  async removeDomain(domain: string) {
    await this._state.update<CertificatesState, void>(
      this.file,
      { domains: [] },
      (s) => {
        if (!s.domains.includes(domain))
          throw new NotFoundException('Not an extra domain');
        return [{ domains: s.domains.filter((d) => d !== domain) }, undefined];
      },
    );
    await this._audit.log('certificate.domain_removed', domain);
    await this._engine.apply();
  }

  private checkDomain(domain: string) {
    if (!DOMAIN_RE.test(domain))
      throw new BadRequestException('Invalid domain');
    return domain;
  }

  private checkName(name: string) {
    if (!CERT_NAME_RE.test(name))
      throw new NotFoundException('Certificate not found');
    return name;
  }
}
