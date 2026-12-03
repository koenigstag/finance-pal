import { randomBytes } from 'node:crypto';
import { TokenCipher } from './token-cipher';

const key = () => randomBytes(32).toString('base64');
const TOKEN = 'uFp0Dnwx9JqUOpg0dROJEDhOlrE4D5jLWIwRrS3TPoMg';

describe('TokenCipher', () => {
  it('gives the token back, and never stores it as it is', () => {
    const cipher = new TokenCipher(key());
    const stored = cipher.encrypt(TOKEN);
    expect(stored).not.toContain(TOKEN);
    expect(stored.startsWith('v1.')).toBe(true);
    expect(cipher.decrypt(stored)).toBe(TOKEN);
  });

  it('encrypts the same token differently each time', () => {
    const cipher = new TokenCipher(key());
    expect(cipher.encrypt(TOKEN)).not.toBe(cipher.encrypt(TOKEN));
  });

  it('refuses a value changed since, or kept under another key', () => {
    const cipher = new TokenCipher(key());
    const stored = cipher.encrypt(TOKEN);
    const parts = stored.split('.');
    parts[3] = Buffer.from('something else').toString('base64url');
    expect(() => cipher.decrypt(parts.join('.'))).toThrow();
    expect(() => new TokenCipher(key()).decrypt(stored)).toThrow();
    expect(() => cipher.decrypt('plain token')).toThrow();
  });

  it('refuses a key of the wrong size', () => {
    expect(() => new TokenCipher(randomBytes(16).toString('base64'))).toThrow();
  });
});
