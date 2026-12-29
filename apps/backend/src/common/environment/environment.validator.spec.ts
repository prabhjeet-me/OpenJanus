import 'reflect-metadata';
import { validate } from './environment.validator.js';

describe('the environment', () => {
  it('has safe defaults; empty values count as unset', () => {
    expect(validate({ ADMIN_PORT: '', ADMIN_COOKIE_SECURE: '' })).toMatchObject(
      {
        NODE_ENV: 'production',
        ADMIN_HOST: '127.0.0.1',
        ADMIN_PORT: 8090,
        ADMIN_COOKIE_SECURE: true,
        ADMIN_UPDATE_CHECK: true,
        ADMIN_OIDC_ALLOWED: [],
      },
    );
  });

  it('reads switches and lists', () => {
    for (const [value, on] of [
      ['false', false],
      ['0', false],
      ['TRUE', true],
      ['yes', true],
    ] as const)
      expect(validate({ ADMIN_COOKIE_SECURE: value }).ADMIN_COOKIE_SECURE).toBe(
        on,
      );
    expect(
      validate({ ADMIN_OIDC_ALLOWED: 'a, b,' }).ADMIN_OIDC_ALLOWED,
    ).toEqual(['a', 'b']);
  });

  it.each([
    { ADMIN_PORT: '0' },
    { ADMIN_SESSION_HOURS: '1000' },
    { ADMIN_OIDC_ISSUER: 'login.test' },
    { ADMIN_OIDC_ROLE: 'a"b' },
  ])('refuses to start with %j', (env) => {
    expect(() => validate(env)).toThrow('Environment validation failed');
  });
});
