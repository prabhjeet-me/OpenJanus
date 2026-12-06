import {
  base32Decode,
  base32Encode,
  hashPassword,
  hotp,
  matchTotp,
  verifyPassword,
  verifyTotp,
} from './crypto.js';

describe('crypto', () => {
  it('hashes and verifies passwords', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash).toMatch(/^scrypt\$/);
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('round-trips base32', () => {
    const buf = Buffer.from('12345678901234567890');
    expect(base32Encode(buf)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
  });

  it('matches the RFC 6238 SHA-1 test vectors', () => {
    const secret = Buffer.from('12345678901234567890');
    // T = 59 s, 1111111109 s, 2000000000 s (8-digit values from the RFC)
    expect(hotp(secret, Math.floor(59 / 30), 8)).toBe('94287082');
    expect(hotp(secret, Math.floor(1111111109 / 30), 8)).toBe('07081804');
    expect(hotp(secret, Math.floor(2000000000 / 30), 8)).toBe('69279037');
  });

  it('accepts the current code and one step of drift only', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    const now = 1111111109_000;
    const code = hotp(base32Decode(secret), Math.floor(now / 30_000));
    expect(verifyTotp(secret, code, now)).toBe(true);
    expect(verifyTotp(secret, code, now + 30_000)).toBe(true);
    expect(verifyTotp(secret, code, now + 90_000)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
  });

  it('tells which time step a code belongs to (replay check)', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    const now = 1111111109_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, hotp(base32Decode(secret), step - 1), now)).toBe(
      step - 1,
    );
    expect(matchTotp(secret, '000000', now)).toBeNull();
  });
});
