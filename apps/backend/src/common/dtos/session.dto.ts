/** Signed-in admin, stored in CLS for the request */
export interface SessionUser {
  /** Local account id, or "oidc:<sub>" */
  id: string;
  /** Username, or the OIDC email / preferred username */
  name: string;
  kind: 'local' | 'oidc';
}

/** Session cookie payload (HMAC-signed, see SessionService) */
export interface SessionPayload extends SessionUser {
  /** Local accounts: bumped on password change / removal to end other sessions */
  ver: number;
  /** Expiry, epoch seconds */
  exp: number;
}
