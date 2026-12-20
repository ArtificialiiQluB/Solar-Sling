// Safe wrapper around the CrazyGames HTML5 SDK v3.
// Gracefully no-ops locally, offline, on Vercel, or when blocked by an ad blocker.

class CrazyGamesBridge {
  constructor() {
    this.sdk = null;
    this.ready = false;
    this.playing = false;
  }

  async init() {
    if (this.ready) return true;
    const sdk = window.CrazyGames?.SDK;
    if (!sdk || typeof sdk.init !== 'function') return false;
    try {
      await sdk.init();
      this.sdk = sdk;
      this.ready = true;
      return true;
    } catch {
      return false;
    }
  }

  gameplayStart() {
    if (this.playing) return;
    this.playing = true;
    try {
      this.sdk?.game?.gameplayStart?.();
    } catch {
      // ignore host errors
    }
  }

  gameplayStop() {
    if (!this.playing) return;
    this.playing = false;
    try {
      this.sdk?.game?.gameplayStop?.();
    } catch {
      // ignore host errors
    }
  }

  happytime() {
    try {
      this.sdk?.game?.happytime?.();
    } catch {
      // ignore host errors
    }
  }
}

export const crazyGames = new CrazyGamesBridge();
