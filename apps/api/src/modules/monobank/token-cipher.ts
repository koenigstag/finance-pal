import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// A bank token is sent to the bank as it is, so unlike passwords and API keys it can't be kept as
// a hash: it's encrypted with the server's BANK_TOKEN_KEY, AES-256-GCM, which also tells a stored
// value that was tampered with, or encrypted under another key, from a good one.
//
// Stored as "v1.<nonce>.<tag>.<ciphertext>", each part base64url; the version leaves room for
// another scheme later.

const VERSION = 'v1';
const NONCE_BYTES = 12;

export class TokenCipher {
  private readonly key: Buffer;

  constructor(base64Key: string) {
    this.key = Buffer.from(base64Key, 'base64');
    if (this.key.length !== 32) {
      throw new Error('The bank token key must be 32 bytes');
    }
  }

  encrypt(token: string): string {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return [VERSION, nonce, cipher.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  /** Throws for a value that isn't one this key encrypted. */
  decrypt(stored: string): string {
    const [version, nonce, tag, ciphertext] = stored.split('.');
    if (version !== VERSION || !nonce || !tag || ciphertext === undefined) {
      throw new Error('Not an encrypted token');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(nonce, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  }
}
