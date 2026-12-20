import { SoundEngine } from './audio.js';
import { crazyGames } from './crazygames.js';
import { SolarSlingEngine } from './engine.js';
import { SUMMIT_ALT } from './palettes.js';

const STORAGE_KEY = 'solar_sling_save_v1';

const DEFAULT_SAVE = {
  bestAltClassic: 0,
  bestAltChaos: 0,
  bestCombo: 1,
  totalShards: 0,
  ascended: false,
  ghostClassic: [],
  ghostChaos: [],
  sound: true,
  showGhost: true,
  reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false,
  highContrast: false,
};

function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SAVE, ...parsed };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

function persistSave(save) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const el = (id) => document.getElementById(id);

const ui = {
  canvas: el('game-canvas'),
  srStatus: el('sr-status'),
  alt: el('hud-alt'),
  sector: el('hud-sector'),
  combo: el('hud-combo'),
  best: el('hud-best'),
  progressFill: el('progress-fill'),
  progressBest: el('progress-best'),
  progressLabel: el('progress-label'),
  shardCount: el('hud-shard-count'),
  stormVignette: el('storm-vignette'),
  sectorBanner: el('sector-banner'),
  sectorBannerAlt: el('sector-banner-alt'),
  sectorBannerName: el('sector-banner-name'),
  liveHint: el('live-hint'),

  overlayTitle: el('overlay-title'),
  overlayPause: el('overlay-pause'),
  overlayGameOver: el('overlay-gameover'),
  overlayVictory: el('overlay-victory'),
  ascendedBadge: el('ascended-badge'),

  btnPlay: el('btn-play'),
  btnAudio: el('btn-audio'),
  iconAudioOn: el('icon-audio-on'),
  iconAudioOff: el('icon-audio-off'),
  btnSettings: el('btn-settings'),
  btnSettingsClose: el('btn-settings-close'),
  settingsPanel: el('settings-panel'),
  btnPause: el('btn-pause'),
  btnResume: el('btn-resume'),
  btnPauseRestart: el('btn-pause-restart'),
  btnPauseMenu: el('btn-pause-menu'),
  btnRetry: el('btn-retry'),
  btnGoMenu: el('btn-go-menu'),
  btnOverdrive: el('btn-overdrive'),
  btnVicRestart: el('btn-vic-restart'),
  btnResetStats: el('btn-reset-stats'),

  modeClassic: el('mode-classic'),
  modeChaos: el('mode-chaos'),

  statTitleBest: el('stat-title-best'),
  statTitleCombo: el('stat-title-combo'),
  statTitleShards: el('stat-title-shards'),

  pauseAlt: el('pause-alt'),
  goKicker: el('go-kicker'),
  goAlt: el('go-alt'),
  goRecord: el('go-record'),
  goBest: el('go-best'),
  goScore: el('go-score'),
  goPerfects: el('go-perfects'),
  goCombo: el('go-combo'),
  goDelta: el('go-delta'),

  vicTime: el('vic-time'),
  vicScore: el('vic-score'),
  vicPerfects: el('vic-perfects'),
  vicShards: el('vic-shards'),

  optSound: el('opt-sound'),
  optGhost: el('opt-ghost'),
  optReducedMotion: el('opt-reduced-motion'),
  optHighContrast: el('opt-high-contrast'),
};

const save = loadSave();
let mode = 'classic';
let lastCombo = 1;
let sectorBannerTimer = 0;
let platformMuted = false;

function announce(msg) {
  ui.srStatus.textContent = '';
  requestAnimationFrame(() => {
    ui.srStatus.textContent = msg;
  });
}

function getBestForMode(m = mode) {
  return m === 'chaos' ? save.bestAltChaos : save.bestAltClassic;
}

function getGhostForMode(m = mode) {
  return m === 'chaos' ? save.ghostChaos : save.ghostClassic;
}

function syncSettingsUI() {
  const effectiveSound = save.sound && !platformMuted;
  sound.setEnabled(effectiveSound);
  ui.optSound.checked = save.sound;
  ui.optSound.disabled = platformMuted;
  ui.optGhost.checked = save.showGhost;
  ui.optReducedMotion.checked = save.reducedMotion;
  ui.optHighContrast.checked = save.highContrast;

  ui.btnAudio.setAttribute('aria-pressed', String(!effectiveSound));
  ui.btnAudio.disabled = platformMuted;
  ui.btnAudio.title = platformMuted ? 'Muted by platform' : 'Sound (M)';
  ui.iconAudioOn.classList.toggle('hidden', !effectiveSound);
  ui.iconAudioOff.classList.toggle('hidden', effectiveSound);

  document.body.classList.toggle('reduced-motion', save.reducedMotion);
  document.body.classList.toggle('high-contrast', save.highContrast);

  engine.setPreferences({
    reducedMotion: save.reducedMotion,
    highContrast: save.highContrast,
    showGhost: save.showGhost,
  });
}

function syncTitleStats() {
  const best = getBestForMode();
  ui.statTitleBest.textContent = `${best}m`;
  ui.statTitleCombo.textContent = `×${save.bestCombo}`;
  ui.statTitleShards.textContent = `${save.totalShards}`;
  ui.best.textContent = `BEST ${best}m`;
  ui.ascendedBadge.classList.toggle('hidden', !save.ascended);

  const pinPct = Math.min(100, (best / SUMMIT_ALT) * 100);
  if (best > 10 && best < SUMMIT_ALT) {
    ui.progressBest.style.left = `${pinPct}%`;
    ui.progressBest.classList.remove('hidden');
  } else {
    ui.progressBest.classList.add('hidden');
  }
}

function setMode(nextMode) {
  mode = nextMode === 'chaos' ? 'chaos' : 'classic';
  ui.modeClassic.classList.toggle('active', mode === 'classic');
  ui.modeClassic.setAttribute('aria-checked', String(mode === 'classic'));
  ui.modeChaos.classList.toggle('active', mode === 'chaos');
  ui.modeChaos.setAttribute('aria-checked', String(mode === 'chaos'));
  engine.setMode(mode);
  engine.setBestData(getBestForMode(mode), getGhostForMode(mode));
  syncTitleStats();
}

function showOnlyOverlay(name) {
  ui.overlayTitle.classList.toggle('hidden', name !== 'title');
  ui.overlayPause.classList.toggle('hidden', name !== 'pause');
  ui.overlayGameOver.classList.toggle('hidden', name !== 'gameover');
  ui.overlayVictory.classList.toggle('hidden', name !== 'victory');
  ui.btnPause.classList.toggle('hidden', name !== 'playing');
  if (name !== 'playing') {
    ui.liveHint.classList.add('hidden');
    ui.stormVignette.style.opacity = '0';
  }
}

function showSectorBanner(sector) {
  clearTimeout(sectorBannerTimer);
  ui.sectorBannerAlt.textContent = `${sector.minAlt}m`;
  ui.sectorBannerName.textContent = sector.name;
  ui.sectorBanner.classList.remove('hidden');
  // Restart animation cleanly
  ui.sectorBanner.style.animation = 'none';
  void ui.sectorBanner.offsetWidth;
  ui.sectorBanner.style.animation = '';
  sectorBannerTimer = setTimeout(() => {
    ui.sectorBanner.classList.add('hidden');
  }, 2400);
}

const sound = new SoundEngine();

const engine = new SolarSlingEngine(ui.canvas, sound, {
  onHUD(data) {
    ui.alt.textContent = String(data.alt);
    ui.sector.textContent = data.overdrive ? 'OVERDRIVE' : data.sector.name;
    ui.sector.dataset.sector = data.overdrive ? 'overdrive' : data.sector.id;
    ui.shardCount.textContent = String(data.shards);
    ui.best.textContent = `BEST ${Math.max(getBestForMode(), data.alt)}m`;

    const pct = Math.min(100, (data.alt / SUMMIT_ALT) * 100);
    ui.progressFill.style.width = `${pct}%`;
    ui.progressLabel.textContent = data.overdrive ? 'OVERDRIVE ∞' : `SUMMIT ${SUMMIT_ALT}m`;

    if (data.combo >= 2) {
      ui.combo.textContent = `×${data.combo}`;
      ui.combo.classList.remove('hidden');
      if (data.combo > lastCombo) {
        ui.combo.classList.remove('pop');
        void ui.combo.offsetWidth;
        ui.combo.classList.add('pop');
        setTimeout(() => ui.combo.classList.remove('pop'), 150);
      }
    } else {
      ui.combo.classList.add('hidden');
    }
    lastCombo = data.combo;

    // Gentle contextual hint only during very first 2 launches
    if (data.state === 'playing' && data.launches < 2 && data.runTime < 12) {
      ui.liveHint.classList.remove('hidden');
    } else {
      ui.liveHint.classList.add('hidden');
    }
  },
  onSector(sec) {
    showSectorBanner(sec);
    announce(`Entered ${sec.name} sector at ${sec.minAlt} meters`);
  },
  onStormProximity(amount) {
    ui.stormVignette.style.opacity = amount.toFixed(2);
  },
  onPauseChange(isPaused, alt) {
    if (isPaused) {
      crazyGames.gameplayStop();
      ui.pauseAlt.textContent = String(alt);
      showOnlyOverlay('pause');
      ui.btnResume.focus({ preventScroll: true });
    } else {
      crazyGames.gameplayStart();
      showOnlyOverlay('playing');
      ui.canvas.focus({ preventScroll: true });
    }
  },
  onGameOver(res) {
    crazyGames.gameplayStop();
    const prevBest = getBestForMode(res.mode);
    const isRecord = res.alt > prevBest;
    if (isRecord && prevBest > 0) {
      crazyGames.happytime();
    }
    if (isRecord) {
      if (res.mode === 'chaos') {
        save.bestAltChaos = res.alt;
        save.ghostChaos = res.ghost;
      } else {
        save.bestAltClassic = res.alt;
        save.ghostClassic = res.ghost;
      }
    }
    save.bestCombo = Math.max(save.bestCombo, res.maxCombo);
    save.totalShards += res.shards;
    persistSave(save);
    engine.setBestData(getBestForMode(res.mode), getGhostForMode(res.mode));

    ui.goKicker.textContent = res.overdrive
      ? 'OVERDRIVE ENDED'
      : res.mode === 'chaos'
        ? 'SWALLOWED · CHAOS MODE'
        : 'CONSUMED BY ECLIPSE';
    ui.goAlt.textContent = String(res.alt);
    ui.goRecord.classList.toggle('hidden', !isRecord);
    ui.goBest.textContent = `${Math.max(prevBest, res.alt)}m`;
    ui.goScore.textContent = res.score.toLocaleString();
    ui.goPerfects.textContent = String(res.perfects);
    ui.goCombo.textContent = `×${res.maxCombo}`;

    const toSummit = Math.max(0, SUMMIT_ALT - res.alt);
    if (isRecord && prevBest > 0) {
      ui.goDelta.textContent = `+${res.alt - prevBest}m past your previous best`;
    } else if (toSummit > 0 && !res.overdrive) {
      ui.goDelta.textContent = `${toSummit}m shy of the Summit`;
    } else {
      ui.goDelta.textContent = res.alt > 0 ? 'One more swing?' : 'Hold to latch · Release on gold arc';
    }

    syncTitleStats();
    showOnlyOverlay('gameover');
    ui.btnRetry.focus({ preventScroll: true });
    announce(`Run ended at ${res.alt} meters. ${isRecord ? 'New best!' : ''}`);
  },
  onVictory(res) {
    crazyGames.gameplayStop();
    crazyGames.happytime();
    save.ascended = true;
    const prevBest = getBestForMode(mode);
    if (res.alt > prevBest) {
      if (mode === 'chaos') {
        save.bestAltChaos = res.alt;
        save.ghostChaos = res.ghost;
      } else {
        save.bestAltClassic = res.alt;
        save.ghostClassic = res.ghost;
      }
    }
    save.bestCombo = Math.max(save.bestCombo, res.maxCombo);
    save.totalShards += res.shards;
    persistSave(save);

    ui.vicTime.textContent = `${res.time.toFixed(1)}s`;
    ui.vicScore.textContent = res.score.toLocaleString();
    ui.vicPerfects.textContent = String(res.perfects);
    ui.vicShards.textContent = String(res.shards);

    syncTitleStats();
    showOnlyOverlay('victory');
    ui.btnOverdrive.focus({ preventScroll: true });
    announce('Summit reached at 1200 meters! Overdrive unlocked.');
  },
});

function startRun() {
  ui.settingsPanel.classList.add('hidden');
  ui.btnSettings.setAttribute('aria-expanded', 'false');
  engine.setBestData(getBestForMode(mode), getGhostForMode(mode));
  showOnlyOverlay('playing');
  engine.startRun();
  crazyGames.gameplayStart();
  ui.canvas.focus({ preventScroll: true });
}

function toggleSettings(force) {
  const open = typeof force === 'boolean' ? force : ui.settingsPanel.classList.contains('hidden');
  if (open && engine.state === 'playing') {
    engine.togglePause();
  }
  ui.settingsPanel.classList.toggle('hidden', !open);
  ui.btnSettings.setAttribute('aria-expanded', String(open));
}

// Pointer controls on canvas
ui.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0) return;
  if (engine.state !== 'playing') return;
  e.preventDefault();
  ui.settingsPanel.classList.add('hidden');
  ui.btnSettings.setAttribute('aria-expanded', 'false');
  ui.canvas.setPointerCapture?.(e.pointerId);
  engine.setInput(true);
});

const releasePointer = (e) => {
  if (e.pointerId !== undefined && ui.canvas.hasPointerCapture?.(e.pointerId)) {
    ui.canvas.releasePointerCapture(e.pointerId);
  }
  engine.setInput(false);
};

window.addEventListener('pointerup', releasePointer);
window.addEventListener('pointercancel', releasePointer);

// Keyboard controls
const HOLD_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

  if (e.code === 'KeyM') {
    save.sound = !save.sound;
    persistSave(save);
    syncSettingsUI();
    return;
  }

  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!ui.settingsPanel.classList.contains('hidden')) {
      toggleSettings(false);
      return;
    }
    if (engine.state === 'playing' || engine.state === 'paused') {
      e.preventDefault();
      engine.togglePause();
    }
    return;
  }

  if (e.code === 'KeyR' && (engine.state === 'gameover' || engine.state === 'paused' || engine.state === 'victory')) {
    e.preventDefault();
    startRun();
    return;
  }

  if (HOLD_KEYS.has(e.code)) {
    if (engine.state === 'playing') {
      e.preventDefault();
      if (!e.repeat) engine.setInput(true);
      return;
    }
    if ((e.code === 'Space') && !e.repeat && engine.state === 'title') {
      // Allow keyboard button activation if focused, else start immediately
      if (!(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        startRun();
      }
      return;
    }
    if (e.code === 'Space' && !e.repeat && engine.state === 'gameover') {
      if (!(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        startRun();
      }
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (HOLD_KEYS.has(e.code)) {
    engine.setInput(false);
  }
});

// Auto-pause cleanly when tab hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine.state === 'playing') {
    engine.togglePause();
  }
});

// Resize listener
window.addEventListener('resize', () => engine.resize());

// Button wiring
ui.btnPlay.addEventListener('click', startRun);
ui.btnRetry.addEventListener('click', startRun);
ui.btnPauseRestart.addEventListener('click', startRun);
ui.btnVicRestart.addEventListener('click', startRun);
ui.btnResume.addEventListener('click', () => engine.togglePause());
ui.btnPause.addEventListener('click', () => engine.togglePause());
ui.btnPauseMenu.addEventListener('click', () => {
  crazyGames.gameplayStop();
  engine.returnToTitle();
  showOnlyOverlay('title');
  syncTitleStats();
});
ui.btnGoMenu.addEventListener('click', () => {
  crazyGames.gameplayStop();
  engine.returnToTitle();
  showOnlyOverlay('title');
  syncTitleStats();
});
ui.btnOverdrive.addEventListener('click', () => {
  showOnlyOverlay('playing');
  engine.enterOverdrive();
  crazyGames.gameplayStart();
  ui.canvas.focus({ preventScroll: true });
});

ui.modeClassic.addEventListener('click', () => setMode('classic'));
ui.modeChaos.addEventListener('click', () => setMode('chaos'));

ui.btnAudio.addEventListener('click', () => {
  save.sound = !save.sound;
  persistSave(save);
  syncSettingsUI();
  if (save.sound) sound.unlock();
});

ui.btnSettings.addEventListener('click', () => toggleSettings());
ui.btnSettingsClose.addEventListener('click', () => toggleSettings(false));

ui.optSound.addEventListener('change', () => {
  save.sound = ui.optSound.checked;
  persistSave(save);
  syncSettingsUI();
  if (save.sound) sound.unlock();
});
ui.optGhost.addEventListener('change', () => {
  save.showGhost = ui.optGhost.checked;
  persistSave(save);
  syncSettingsUI();
});
ui.optReducedMotion.addEventListener('change', () => {
  save.reducedMotion = ui.optReducedMotion.checked;
  persistSave(save);
  syncSettingsUI();
});
ui.optHighContrast.addEventListener('change', () => {
  save.highContrast = ui.optHighContrast.checked;
  persistSave(save);
  syncSettingsUI();
});

ui.btnResetStats.addEventListener('click', () => {
  save.bestAltClassic = 0;
  save.bestAltChaos = 0;
  save.bestCombo = 1;
  save.totalShards = 0;
  save.ascended = false;
  save.ghostClassic = [];
  save.ghostChaos = [];
  persistSave(save);
  engine.setBestData(0, []);
  syncTitleStats();
  announce('Saved stats reset.');
});

// Expose lightweight read-only snapshot for debugging/verification
window.__SOLAR_SLING__ = {
  getSnapshot: () => engine.getSnapshot(),
};

// Boot
syncSettingsUI();
setMode('classic');
showOnlyOverlay('title');
engine.startLoop();

crazyGames
  .init({
    onMuteChange(muted) {
      platformMuted = Boolean(muted);
      syncSettingsUI();
    },
  })
  .then((ok) => {
    if (!ok) return;
    crazyGames.loadingStart();
    requestAnimationFrame(() => {
      crazyGames.loadingStop();
      // If user clicked Play before SDK finished initializing, sync active state
      if (engine.state === 'playing') {
        crazyGames.gameplayStart();
      }
    });
  });
