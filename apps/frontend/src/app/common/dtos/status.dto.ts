/** Output of the engine's `openjanus status` (mirrors apps/backend/src/modules/engine/engine.dto.ts) */
export interface EngineStatus {
  version: string;
  services: { nginx: boolean; cron: boolean; vpn_dns: boolean; admin: boolean };
  nginx: NginxStatus | null;
  sites: { errors: { id: string | null; error: string }[] } | null;
  certificates: CertificatesStatus;
  vpn: VpnStatus | { enabled: false };
  admin: { domain: string; public: boolean; raw_config: boolean };
}

export interface NginxStatus {
  applied_at: string;
  /** false when at least one file was skipped */
  ok: boolean;
  files: {
    source: 'builtin' | 'admin' | 'file' | 'ui' | 'raw';
    file: string;
    applied: boolean;
    error: string | null;
  }[];
}

export interface CertificatesStatus {
  domains: DomainCertificate[];
  certificates: { name: string; not_after: string; domains: string[] }[];
}

export interface DomainCertificate {
  domain: string;
  /** env = CB_DOMAINS, admin = ADMIN_DOMAIN, ui = an admin UI site, extra = added on the certificates page */
  source: 'env' | 'admin' | 'ui' | 'extra';
  status: 'valid' | 'expiring' | 'expired' | 'pending' | 'failed';
  certificate: string | null;
  not_after: string | null;
  days_left: number | null;
  last_error: { last_failure_at: string; error: string } | null;
}

export interface VpnStatus {
  enabled: true;
  up: boolean;
  endpoint: string;
  port: number;
  dns: boolean;
  subnet: string;
  server_public_key: string;
  peers: PeerStatus[];
  errors: { name: string; source: string; error: string }[];
}

export interface PeerStatus {
  name: string;
  ip: string;
  enabled: boolean;
  /** env = WG_PEERS (read-only here), ui = added in the admin UI */
  source: 'env' | 'ui';
  public_key: string | null;
  endpoint: string | null;
  latest_handshake: string | null;
  rx_bytes: number;
  tx_bytes: number;
  /** What the device is (admin UI peers) */
  note?: string | null;
}
