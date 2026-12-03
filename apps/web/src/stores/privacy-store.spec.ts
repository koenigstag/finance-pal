import { beforeEach, describe, expect, it } from 'vitest';
import { PRIVACY_STORAGE_KEY, PrivacyStore } from './privacy-store';

describe('PrivacyStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts off, with amounts shown', () => {
    expect(new PrivacyStore().amountsHidden).toBe(false);
  });

  it('remembers being turned on across a reload, and forgets it when turned off', () => {
    const store = new PrivacyStore();
    store.toggle();
    expect(store.amountsHidden).toBe(true);
    expect(new PrivacyStore().amountsHidden).toBe(true);

    store.toggle();
    expect(localStorage.getItem(PRIVACY_STORAGE_KEY)).toBeNull();
    expect(new PrivacyStore().amountsHidden).toBe(false);
  });

  it('follows a switch made in another tab', () => {
    const store = new PrivacyStore();
    localStorage.setItem(PRIVACY_STORAGE_KEY, 'on');
    window.dispatchEvent(new StorageEvent('storage', { key: PRIVACY_STORAGE_KEY }));
    expect(store.amountsHidden).toBe(true);

    localStorage.removeItem(PRIVACY_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: PRIVACY_STORAGE_KEY }));
    expect(store.amountsHidden).toBe(false);
  });

  it('reads an unknown stored value as off', () => {
    localStorage.setItem(PRIVACY_STORAGE_KEY, 'maybe');
    expect(new PrivacyStore().amountsHidden).toBe(false);
  });
});
