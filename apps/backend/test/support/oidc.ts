import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');

/** A small OpenID Connect provider (client `openjanus`, secret `secret`) */
export async function startProvider() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwt = (claims: object) => {
    const data = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'test' })}.${b64(claims)}`;
    return `${data}.${sign('sha256', Buffer.from(data), privateKey).toString('base64url')}`;
  };
  /** Codes handed out: what the sign-in asked for and who signed in */
  const codes = new Map<
    string,
    { query: URLSearchParams; id: object; access: object }
  >();
  const provider = {
    url: '',
    down: false,
    /** Signs someone in at the provider: the address it sends the browser back to */
    approve(authorizationUrl: string, id: object, access: object = {}) {
      const query = new URL(authorizationUrl).searchParams;
      const code = randomUUID();
      codes.set(code, { query, id, access });
      const back = new URL(query.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', query.get('state')!);
      return back.pathname + back.search;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
  const token = (body: URLSearchParams, authorization = '') => {
    const saved = codes.get(body.get('code') ?? '');
    codes.delete(body.get('code') ?? '');
    const challenge = createHash('sha256')
      .update(body.get('code_verifier') ?? '')
      .digest('base64url');
    const secret =
      body.get('client_secret') ??
      Buffer.from(authorization.replace('Basic ', ''), 'base64')
        .toString()
        .split(':')[1];
    if (
      !saved ||
      secret !== 'secret' ||
      challenge !== saved.query.get('code_challenge')
    )
      return null;
    const now = Math.floor(Date.now() / 1000);
    const base = {
      iss: provider.url,
      aud: 'openjanus',
      iat: now,
      exp: now + 300,
      sub: 'user-1',
    };
    return {
      token_type: 'Bearer',
      expires_in: 300,
      access_token: jwt({ ...base, ...saved.access }),
      id_token: jwt({ ...base, nonce: saved.query.get('nonce'), ...saved.id }),
    };
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const send = (status: number, body: object) =>
        res
          .writeHead(status, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(body));
      if (provider.down) return send(503, {});
      if (req.url === '/.well-known/openid-configuration')
        return send(200, {
          issuer: provider.url,
          authorization_endpoint: `${provider.url}/auth`,
          token_endpoint: `${provider.url}/token`,
          jwks_uri: `${provider.url}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        });
      if (req.url === '/jwks')
        return send(200, {
          keys: [
            { ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig' },
          ],
        });
      const answer = token(
        new URLSearchParams(Buffer.concat(chunks).toString()),
        req.headers.authorization,
      );
      return answer ? send(200, answer) : send(400, { error: 'invalid_grant' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  provider.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return provider;
}
