import { makeAutoObservable } from 'mobx';

export const PRIVACY_STORAGE_KEY = 'ft.privacy';

/**
 * Privacy mode: every amount on screen reads as •••• while it's on, for opening the app on a bus,
 * at work or while showing someone the screen. A per-device setting, like the theme: a phone can
 * keep it on while the laptop doesn't. It survives a reload, and a tab follows another's switch.
 *
 * Amounts in push notifications are a separate, per-person setting on the profile: a notification
 * is written on the server, for every device its owner has.
 */
export class PrivacyStore {
  amountsHidden = false;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
    this.amountsHidden = readStored();

    window.addEventListener('storage', (event) => {
      if (event.key === PRIVACY_STORAGE_KEY || event.key === null) {
        this.setAmountsHidden(readStored(), { persist: false });
      }
    });
  }

  toggle(): void {
    this.setAmountsHidden(!this.amountsHidden);
  }

  setAmountsHidden(hidden: boolean, { persist = true }: { persist?: boolean } = {}): void {
    this.amountsHidden = hidden;
    if (persist) {
      writeStored(hidden);
    }
  }
}

function readStored(): boolean {
  try {
    return localStorage.getItem(PRIVACY_STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

function writeStored(hidden: boolean): void {
  try {
    if (hidden) {
      localStorage.setItem(PRIVACY_STORAGE_KEY, 'on');
    } else {
      localStorage.removeItem(PRIVACY_STORAGE_KEY);
    }
  } catch {
    // Still applies for this page load.
  }
}
