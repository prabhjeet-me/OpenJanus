import { Transform } from 'class-transformer';
import { Matches, MaxLength } from 'class-validator';
import { DOMAIN_RE } from '../sites/sites.dto.js';

/** Lineage names: a domain, maybe with certbot's -0001 suffix (CERT_NAME_RE in certs.sh) */
export const CERT_NAME_RE =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}(-[0-9]{4})?$/;

/** A domain that gets a certificate without a site (for hand-written or raw configs) */
export class ExtraDomainDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(DOMAIN_RE, {
    message: 'a host name like app.example.com (no wildcard)',
  })
  @MaxLength(253)
  domain: string;
}

/** state/certificates.json */
export interface CertificatesState {
  domains: string[];
}
