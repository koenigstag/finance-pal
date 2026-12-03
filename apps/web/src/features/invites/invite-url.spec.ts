import { describe, expect, it } from 'vitest';
import { inviteUrl } from './invite-url';

describe('inviteUrl', () => {
  it('puts the token after the app root', () => {
    expect(inviteUrl('abc_DEF-123', 'https://pal.example', '/')).toBe('https://pal.example/invite/abc_DEF-123');
  });

  it('keeps the path a GitHub Pages project site is served from', () => {
    expect(inviteUrl('abc', 'https://someone.github.io', '/finance-pal/')).toBe('https://someone.github.io/finance-pal/invite/abc');
    expect(inviteUrl('abc', 'https://someone.github.io', '/finance-pal')).toBe('https://someone.github.io/finance-pal/invite/abc');
  });
});
