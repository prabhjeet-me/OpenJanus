import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as client from 'openid-client';
import { SessionUser } from '../../common/dtos/session.dto.js';
import { EnvironmentVariables } from '../../common/environment/environment.validator.js';

/** PKCE verifier, state and nonce kept in a short-lived signed cookie during sign-in */
export interface OidcFlow {
  verifier: string;
  state: string;
  nonce: string;
  exp: number;
}

/**
 * Optional single sign-on with any OpenID Connect provider (Keycloak, Google,
 * Authentik...). Enabled when issuer, client id and an access rule
 * (ADMIN_OIDC_ALLOWED and/or ADMIN_OIDC_ROLE) are set: without a rule anyone
 * with an account at the provider could manage the server, so it stays off.
 */
@Injectable()
export class OidcService {
  private readonly _logger = new Logger('OIDC');
  private _config?: Promise<client.Configuration>;

  constructor(
    private readonly _env: ConfigService<EnvironmentVariables, true>,
  ) {
    const issuer = this._env.get('ADMIN_OIDC_ISSUER', { infer: true });
    if (issuer && !this.hasRule()) {
      this._logger.error(
        'ADMIN_OIDC_ISSUER is set but neither ADMIN_OIDC_ALLOWED nor ADMIN_OIDC_ROLE: single sign-on stays off',
      );
    }
  }

  get enabled() {
    return !!(
      this._env.get('ADMIN_OIDC_ISSUER', { infer: true }) &&
      this._env.get('ADMIN_OIDC_CLIENT_ID', { infer: true }) &&
      this.hasRule()
    );
  }

  get name() {
    return this._env.get('ADMIN_OIDC_NAME', { infer: true });
  }

  private hasRule() {
    return (
      this._env.get('ADMIN_OIDC_ALLOWED', { infer: true }).length > 0 ||
      !!this._env.get('ADMIN_OIDC_ROLE', { infer: true })
    );
  }

  /** Provider metadata (discovered once, retried after a failure) */
  private configuration() {
    if (!this.enabled)
      throw new NotFoundException('Single sign-on is not configured');
    this._config ??= (async () => {
      const issuer = this._env.get('ADMIN_OIDC_ISSUER', { infer: true })!;
      return client.discovery(
        new URL(issuer),
        this._env.get('ADMIN_OIDC_CLIENT_ID', { infer: true })!,
        this._env.get('ADMIN_OIDC_CLIENT_SECRET', { infer: true }),
        undefined,
        // Plain http only for local development providers
        issuer.startsWith('http://')
          ? { execute: [client.allowInsecureRequests] }
          : undefined,
      );
    })().catch((e) => {
      this._config = undefined;
      this._logger.error(`Provider not reachable: ${e?.message}`);
      throw e;
    });
    return this._config;
  }

  /** Authorization URL and the values to keep until the callback */
  async start(redirectUri: string): Promise<{ url: string; flow: OidcFlow }> {
    const config = await this.configuration();
    const flow: OidcFlow = {
      verifier: client.randomPKCECodeVerifier(),
      state: client.randomState(),
      nonce: client.randomNonce(),
      exp: Math.floor(Date.now() / 1000) + 600,
    };
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid email profile',
      code_challenge: await client.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: 'S256',
      state: flow.state,
      nonce: flow.nonce,
    });
    return { url: url.href, flow };
  }

  /** Exchanges the code, checks the access rule and returns the session user */
  async finish(currentUrl: string, flow: OidcFlow): Promise<SessionUser> {
    const config = await this.configuration();
    const tokens = await client.authorizationCodeGrant(
      config,
      new URL(currentUrl),
      {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
      },
    );
    const claims: Record<string, any> = {
      ...this.accessTokenClaims(tokens.access_token),
      ...tokens.claims(),
    };
    const name = String(
      claims.email ?? claims.preferred_username ?? claims.sub,
    );
    if (!this.allowed(claims)) {
      this._logger.warn(
        `Sign-in refused for ${name}: not in ADMIN_OIDC_ALLOWED and without ADMIN_OIDC_ROLE`,
      );
      throw new ForbiddenException(
        `${name} is not allowed to manage this server`,
      );
    }
    return { id: `oidc:${claims.sub}`, name, kind: 'oidc' };
  }

  /** ADMIN_OIDC_ALLOWED (email / username) or ADMIN_OIDC_ROLE (any roles / groups claim) */
  allowed(claims: Record<string, any>): boolean {
    const allowed = this._env
      .get('ADMIN_OIDC_ALLOWED', { infer: true })
      .map((v) => v.toLowerCase());
    const ids = [claims.email, claims.preferred_username]
      .filter(Boolean)
      .map((v: string) => v.toLowerCase());
    if (claims.email && claims.email_verified === false) ids.shift();
    if (ids.some((id) => allowed.includes(id))) return true;

    const role = this._env.get('ADMIN_OIDC_ROLE', { infer: true });
    if (!role) return false;
    const roles = [
      ...(claims.realm_access?.roles ?? []),
      ...Object.values<any>(claims.resource_access ?? {}).flatMap(
        (c) => c?.roles ?? [],
      ),
      ...(Array.isArray(claims.roles) ? claims.roles : []),
      ...(Array.isArray(claims.groups)
        ? claims.groups.map((g: string) => g.replace(/^\//, ''))
        : []),
    ];
    return roles.includes(role);
  }

  /** Roles are often only in the access token (Keycloak); it came straight from the token endpoint */
  private accessTokenClaims(token?: string): Record<string, unknown> {
    try {
      return token?.split('.').length === 3
        ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
        : {};
    } catch {
      return {};
    }
  }
}
