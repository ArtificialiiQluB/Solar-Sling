import {
  SUMMIT_ALT,
  clamp,
  getPaletteAtAltitude,
  getSectorForAltitude,
  lerp,
  rgb,
} from './palettes.js';

const PX_PER_METER = 10;
const WALL_X = 330;
const MAX_PARTICLES = 160;
const MAX_TEXTS = 10;
const MAX_TRAIL = 26;
const MAX_GHOST_SAMPLES = 1200;

export class SolarSlingEngine {
  constructor(canvas, sound, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sound = sound;
    this.cb = callbacks;

    this.dpr = 1;
    this.viewW = 800;
    this.viewH = 600;
    this.worldScale = 1;

    this.state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover' | 'victory'
    this.mode = 'classic'; // 'classic' | 'chaos'
    this.overdrive = false;
    this.reducedMotion = false;
    this.highContrast = false;
    this.showGhost = true;

    this.bestAlt = 0;
    this.bestGhost = [];
    this.hasPassedBest = false;

    this.inputHeld = false;
    this.inputBuffer = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.time = 0;
    this.runTime = 0;
    this.rafId = 0;
    this.lastFrame = 0;

    // Static background stars (generated once, reused forever)
    this.stars = Array.from({ length: 90 }, (_, i) => ({
      x: ((i * 73.13) % 1) * 2 - 1,
      y: ((i * 41.79) % 1),
      size: 0.9 + (i % 3) * 0.65,
      twinkle: (i * 1.37) % (Math.PI * 2),
      parallax: 0.04 + (i % 4) * 0.025,
    }));

    this._resetWorld('title');
    this.resize();
  }

  _resetWorld(targetState = 'playing') {
    this.state = targetState;
    this.overdrive = false;
    this.runTime = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.inputBuffer = 0;
    this.hasPassedBest = this.bestAlt <= 0;

    this.score = 0;
    this.alt = 0;
    this.maxAlt = 0;
    this.shards = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.perfects = 0;
    this.launches = 0;
    this.lastSectorId = 'dawn';
    this.crossedSummit = false;
    this.demoTargetAnchorId = null;

    this.player = {
      x: 0,
      y: 0,
      vx: 0,
      vy: -430,
      radius: 10.5,
      tetherId: null,
      orbitRadius: 78,
      orbitAngle: Math.PI / 2,
      orbitDir: 1,
      orbitSpeed: 400,
      orbitTime: 0,
      boosted: false,
      sweetSpot: false,
      alive: true,
      coyoteTimer: 0,
    };

    this.cameraY = -120;
    this.cameraZoom = 1;
    this.stormY = 360;
    this.stormWavePhase = 0;

    this.anchors = [];
    this.pickups = [];
    this.barriers = [];
    this.particles = [];
    this.texts = [];
    this.trail = [];
    this.nextAnchorId = 1;
    this.genY = 0;
    this.genSide = 1;

    this.ghostRun = [];
    this.ghostSampleTimer = 0;
    this.lastHUDPush = 0;

    // Seed generous opening anchors so the first 3 swings feel effortless
    this._addAnchor(0, -135, 'standard');
    this._addAnchor(92, -275, 'standard');
    this._addAnchor(-88, -420, 'standard');
    this.genY = -420;
    this.genSide = 1;

    // Spawn shards along opening curve
    this._addPickup(48, -206);
    this._addPickup(2, -352);

    this._generateAhead();

    if (targetState === 'playing') {
      this._spawnBurst(0, 0, '#ffe08a', 14, 150);
    }

    this._pushHUD(true);
  }

  setMode(mode) {
    this.mode = mode === 'chaos' ? 'chaos' : 'classic';
  }

  setPreferences({ reducedMotion, highContrast, showGhost }) {
    if (typeof reducedMotion === 'boolean') this.reducedMotion = reducedMotion;
    if (typeof highContrast === 'boolean') this.highContrast = highContrast;
    if (typeof showGhost === 'boolean') this.showGhost = showGhost;
  }

  setBestData(bestAlt, bestGhost = []) {
    this.bestAlt = Number.isFinite(bestAlt) ? bestAlt : 0;
    this.bestGhost = Array.isArray(bestGhost) ? bestGhost : [];
  }

  startRun() {
    this.inputHeld = false;
    this._resetWorld('playing');
    // Launch smoothly right onto first anchor opportunity
    this.player.vy = -445;
    this.player.vx = 14;
    this.sound.unlock();
    this.sound.playStart();
  }

  enterOverdrive() {
    if (this.state !== 'victory') return;
    this.state = 'playing';
    this.overdrive = true;
    this.player.vy = -620;
    this.player.tetherId = null;
    this.stormY = Math.max(this.stormY, this.player.y + 420);
    this._spawnBurst(this.player.x, this.player.y, '#66ffda', 26, 260);
    this._addText(this.player.x, this.player.y - 36, 'OVERDRIVE!', '#66ffda', 1.25);
    this.sound.playStart();
    this._pushHUD(true);
  }

  returnToTitle() {
    this.inputHeld = false;
    this._resetWorld('title');
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.inputHeld = false;
      this.cb.onPauseChange?.(true, Math.round(this.maxAlt));
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.lastFrame = performance.now();
      this.cb.onPauseChange?.(false, Math.round(this.maxAlt));
    }
  }

  setInput(held) {
    if (this.state !== 'playing') return;
    const prev = this.inputHeld;
    this.inputHeld = held;
    if (held && !prev) {
      this.sound.unlock();
      this.inputBuffer = 0.22; // generous input buffering
      this._tryLatch();
    } else if (!held && prev) {
      this._releaseTether();
    }
  }

  resize() {
    const rect = this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : { width: window.innerWidth, height: window.innerHeight };
    this.viewW = Math.max(320, Math.floor(rect.width));
    this.viewH = Math.max(400, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    // Responsive horizontal framing so ±WALL_X fits cleanly on narrow phones & looks spacious on desktop
    this.worldScale = clamp(Math.min(this.viewW / 740, this.viewH / 760), 0.52, 1.18);
  }

  startLoop() {
    if (this.rafId) return;
    this.lastFrame = performance.now();
    const tick = (now) => {
      const rawDt = (now - this.lastFrame) / 1000;
      this.lastFrame = now;
      const dt = clamp(rawDt, 0, 0.05);
      this._update(dt);
      this._render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  getSnapshot() {
    return {
      state: this.state,
      mode: this.mode,
      overdrive: this.overdrive,
      altitude: Math.round(this.maxAlt),
      currentAlt: Math.round(this.alt),
      score: Math.round(this.score),
      shards: this.shards,
      combo: this.combo,
      maxCombo: this.maxCombo,
      perfects: this.perfects,
      launches: this.launches,
      tethered: this.player.tetherId !== null,
      playerX: Math.round(this.player.x),
      playerY: Math.round(this.player.y),
      stormY: Math.round(this.stormY),
      anchors: this.anchors.length,
      particles: this.particles.length,
    };
  }

  _addAnchor(x, y, type = 'standard') {
    const altM = Math.max(0, -y / PX_PER_METER);
    const id = this.nextAnchorId++;
    const anchor = {
      id,
      x,
      y,
      baseX: x,
      type,
      radius: type === 'boost' ? 19 : 16,
      used: false,
      broken: false,
      fuse: 0,
      fuseMax: clamp(1.95 - (altM / 1200) * 0.55, 1.32, 1.95),
      phase: (id * 1.17) % (Math.PI * 2),
      moveAmp: type === 'mover' ? 76 + Math.random() * 58 : 0,
      moveSpeed: type === 'mover' ? 1.15 + Math.random() * 0.65 + (altM / 2000) : 0,
      phaseCycle: 3.1,
      phaseActive: true,
      pulse: 0,
    };
    this.anchors.push(anchor);
    return anchor;
  }

  _addPickup(x, y) {
    this.pickups.push({
      x,
      y,
      collected: false,
      bob: Math.random() * Math.PI * 2,
    });
  }

  _generateAhead() {
    const horizonY = this.cameraY - 1200;
    while (this.genY > horizonY) {
      const altM = Math.max(0, -this.genY / PX_PER_METER);
      const diff = clamp(altM / SUMMIT_ALT, 0, 1.3);
      const stepY = lerp(148, 204, clamp(diff, 0, 1)) + (Math.random() - 0.35) * 28;
      const nextY = this.genY - clamp(stepY, 136, 218);

      // Gentle zigzag rhythm with controlled variety
      if (Math.random() < 0.78) this.genSide *= -1;
      const prevAnchor = this.anchors[this.anchors.length - 1];
      const prevX = prevAnchor ? prevAnchor.baseX : 0;

      const minOffset = lerp(65, 95, clamp(diff, 0, 1));
      const maxOffset = lerp(175, 225, clamp(diff, 0, 1));
      let nextX = prevX + this.genSide * lerp(minOffset, maxOffset, Math.random());

      // Keep well inside walls
      if (nextX > 250) {
        this.genSide = -1;
        nextX = prevX - lerp(minOffset, 185, Math.random());
      } else if (nextX < -250) {
        this.genSide = 1;
        nextX = prevX + lerp(minOffset, 185, Math.random());
      }
      nextX = clamp(nextX, -245, 245);

      // Choose anchor type by altitude sector
      let type = 'standard';
      const r = Math.random();
      if (altM >= 650 && r < 0.14) {
        type = 'phase';
      } else if (altM >= 480 && r < 0.28) {
        type = 'boost';
      } else if (altM >= 320 && r < 0.44) {
        type = 'mover';
      } else if (altM >= 150 && r < 0.62) {
        type = 'crumble';
      } else if (altM >= 90 && r > 0.91) {
        type = 'boost';
      }

      this._addAnchor(nextX, nextY, type);

      // Place shards along inviting arc paths
      if (Math.random() < 0.68 && prevAnchor) {
        const midX = lerp(prevX, nextX, 0.5) + (Math.random() - 0.5) * 44;
        const midY = lerp(prevAnchor.y, nextY, 0.5);
        this._addPickup(clamp(midX, -270, 270), midY);
      }

      // Introduce clean barrier gates from 500m+ with generous clearance
      if (altM >= 500 && prevAnchor && Math.random() < lerp(0.14, 0.3, clamp((altM - 500) / 700, 0, 1))) {
        const barY = (prevAnchor.y + nextY) * 0.5;
        const fromLeft = Math.random() < 0.5;
        const width = lerp(135, 195, clamp((altM - 500) / 800, 0, 1));
        this.barriers.push({
          x: fromLeft ? -WALL_X : WALL_X - width,
          y: barY,
          w: width,
          h: 12,
        });
      }

      this.genY = nextY;
    }
  }

  _getCaptureRadius() {
    const diff = clamp(this.maxAlt / SUMMIT_ALT, 0, 1);
    return lerp(225, 192, diff);
  }

  _getSweetSpotThreshold() {
    const diff = clamp(this.maxAlt / SUMMIT_ALT, 0, 1);
    const base = this.mode === 'chaos' ? 0.62 : 0.54;
    return lerp(base, 0.68, diff);
  }

  _findBestAnchor() {
    const range = this._getCaptureRadius();
    let best = null;
    let bestScore = Infinity;
    for (const a of this.anchors) {
      if (a.broken || !a.phaseActive) continue;
      const dx = a.x - this.player.x;
      const dy = a.y - this.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > range) continue;
      // Slightly prefer anchors above the player so upward flow feels intuitive
      const bias = dy < 20 ? -36 : 48;
      const score = dist + bias;
      if (score < bestScore) {
        bestScore = score;
        best = a;
      }
    }
    return best;
  }

  _tryLatch(forcedAnchor = null) {
    if (this.player.tetherId !== null) return false;
    const anchor = forcedAnchor || this._findBestAnchor();
    if (!anchor) return false;

    const p = this.player;
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    const dist = Math.hypot(dx, dy) || 1;
    const angle = Math.atan2(dy, dx);

    // Choose natural rotation direction from cross product of r x v
    const cross = dx * p.vy - dy * p.vx;
    let dir = cross >= 0 ? 1 : -1;
    if (Math.abs(cross) < 4000) {
      // Gently prefer spinning upward
      dir = dx < 0 ? 1 : -1;
    }

    const tangentSpeed = Math.hypot(p.vx, p.vy);
    const diff = clamp(this.maxAlt / SUMMIT_ALT, 0, 1);
    const baseOrbitSpeed = lerp(395, 485, diff) + Math.min(this.combo - 1, 8) * 14;
    const targetSpeed = anchor.type === 'boost' ? baseOrbitSpeed * 1.32 : Math.max(baseOrbitSpeed, Math.min(tangentSpeed * 1.04, 640));

    p.tetherId = anchor.id;
    p.orbitRadius = clamp(dist, 56, 108);
    p.orbitAngle = angle;
    p.orbitDir = dir;
    p.orbitSpeed = targetSpeed;
    p.orbitTime = 0;
    p.boosted = anchor.type === 'boost';
    p.sweetSpot = false;

    anchor.used = true;
    anchor.pulse = 1;
    this.inputBuffer = 0;

    if (this.state === 'playing') {
      this.sound.playLatch(p.boosted);
      this._spawnBurst(anchor.x, anchor.y, p.boosted ? '#66ffda' : '#ffe29a', p.boosted ? 12 : 7, 110);
    }
    return true;
  }

  _releaseTether() {
    const p = this.player;
    if (p.tetherId === null) return;
    const anchor = this.anchors.find((a) => a.id === p.tetherId);
    p.tetherId = null;

    // Tangent launch direction
    const tx = -Math.sin(p.orbitAngle) * p.orbitDir;
    const ty = Math.cos(p.orbitAngle) * p.orbitDir;

    const sweetThresh = this._getSweetSpotThreshold();
    const isPerfect = -ty >= sweetThresh;
    const boostMult = (isPerfect ? 1.2 : 1.0) * (p.boosted ? 1.24 : 1.0);
    const launchSpeed = clamp(p.orbitSpeed * boostMult, 390, 790);

    p.vx = tx * launchSpeed;
    p.vy = ty * launchSpeed;

    // Generous upward nudge on sweet-spot release
    if (isPerfect && p.vy > -440) {
      p.vy = -455;
    }

    p.boosted = false;
    p.sweetSpot = false;

    if (this.state === 'playing') {
      this.launches++;
      if (isPerfect) {
        this.combo = Math.min(12, this.combo + 1);
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.perfects++;
        this.score += 25 * this.combo;
        this.hitstop = this.reducedMotion ? 0 : 0.026;
        this.shake = this.reducedMotion ? 0 : Math.min(7, 2.5 + this.combo * 0.4);
        this._spawnBurst(p.x, p.y, '#ffd166', 14, 195);
        const label = this.combo >= 4 ? `PERFECT ×${this.combo}` : 'PERFECT!';
        this._addText(p.x, p.y - 22, label, '#ffe08a', this.combo >= 4 ? 1.15 : 1);
      } else {
        if (-ty < 0.15) {
          this.combo = 1;
        }
        this.score += 10;
        this._spawnBurst(p.x, p.y, '#ffffff', 6, 100);
      }
      this.sound.playRelease(isPerfect, this.combo);
      this._pushHUD(true);
    }

    if (anchor && anchor.type === 'crumble' && !anchor.broken) {
      // Give a satisfying shatter slightly after launching off
      anchor.fuse = Math.max(anchor.fuse, anchor.fuseMax - 0.18);
    }
  }

  _updateAutoPilot(dt) {
    const p = this.player;
    // Gently keep the title screen alive & mesmerizing
    if (p.tetherId === null) {
      const target = this._findBestAnchor();
      if (target && target.id !== this.demoTargetAnchorId) {
        if (target.y < p.y + 40 || p.vy > 80) {
          this.demoTargetAnchorId = target.id;
          this._tryLatch(target);
        }
      }
      // Safety net if autopilot ever dips too low
      if (p.y > this.cameraY + 260) {
        p.vy = -520;
        p.vx = (0 - p.x) * 1.2;
      }
    } else {
      const ty = Math.cos(p.orbitAngle) * p.orbitDir;
      const tx = -Math.sin(p.orbitAngle) * p.orbitDir;
      const nextAnchor = this.anchors.find((a) => a.y < this.player.y - 90 && !a.broken);
      const wantDirX = nextAnchor ? Math.sign(nextAnchor.x - p.x) : 0;
      const aligned = wantDirX === 0 || Math.sign(tx) === wantDirX || p.orbitTime > 0.85;
      if ((-ty >= 0.72 && aligned && p.orbitTime > 0.18) || p.orbitTime > 1.45) {
        this._releaseTether();
      }
    }
    this.stormY = this.cameraY + 460;
    void dt;
  }

  _update(dt) {
    this.time += dt;
    this.stormWavePhase += dt * (this.mode === 'chaos' ? 3.2 : 2.1);

    if (this.state === 'paused' || this.state === 'gameover' || this.state === 'victory') {
      this._updateParticles(dt * 0.5);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 26);
    }

    if (this.state === 'playing') {
      this.runTime += dt;
    }

    // Update anchors (movers, phase blinkers, crumbling fuses)
    for (const a of this.anchors) {
      if (a.pulse > 0) a.pulse = Math.max(0, a.pulse - dt * 3.2);
      if (a.type === 'mover' && !a.broken) {
        a.x = a.baseX + Math.sin(this.time * a.moveSpeed + a.phase) * a.moveAmp;
        a.x = clamp(a.x, -WALL_X + 46, WALL_X - 46);
      }
      if (a.type === 'phase' && !a.broken) {
        const cyclePos = ((this.time + a.phase) % a.phaseCycle) / a.phaseCycle;
        // Stay solid 68% of the time; never vanish while player is latched onto it!
        a.phaseActive = cyclePos < 0.68 || this.player.tetherId === a.id;
      }
      if (a.type === 'crumble' && a.used && !a.broken) {
        a.fuse += dt;
        if (a.fuse >= a.fuseMax) {
          a.broken = true;
          if (this.player.tetherId === a.id) {
            this._releaseTether();
          }
          if (this.state === 'playing') {
            this.sound.playShatter();
            this._spawnBurst(a.x, a.y, '#ff8f54', 16, 180);
          }
        }
      }
    }

    // Demo autopilot when on title screen
    if (this.state === 'title') {
      this._updateAutoPilot(dt);
    }

    // Input buffer auto-latch
    if (this.state === 'playing' && this.inputHeld && this.player.tetherId === null) {
      if (this.inputBuffer > 0) this.inputBuffer = Math.max(0, this.inputBuffer - dt);
      this._tryLatch();
    }

    // Update player physics
    const p = this.player;
    if (p.tetherId !== null) {
      const anchor = this.anchors.find((a) => a.id === p.tetherId);
      if (!anchor || anchor.broken) {
        this._releaseTether();
      } else {
        p.orbitTime += dt;
        // Ease orbit radius softly toward sweet visual orbit radius
        const targetR = anchor.type === 'boost' ? 72 : 76;
        p.orbitRadius = lerp(p.orbitRadius, targetR, clamp(dt * 4.5, 0, 1));
        const omega = p.orbitSpeed / p.orbitRadius;
        p.orbitAngle += p.orbitDir * omega * dt;
        p.x = anchor.x + Math.cos(p.orbitAngle) * p.orbitRadius;
        p.y = anchor.y + Math.sin(p.orbitAngle) * p.orbitRadius;

        const tx = -Math.sin(p.orbitAngle) * p.orbitDir;
        const ty = Math.cos(p.orbitAngle) * p.orbitDir;
        p.vx = tx * p.orbitSpeed;
        p.vy = ty * p.orbitSpeed;
        p.sweetSpot = -ty >= this._getSweetSpotThreshold();
      }
    } else {
      const diff = clamp(this.maxAlt / SUMMIT_ALT, 0, 1);
      const gravity = lerp(595, 705, diff);
      p.vy += gravity * dt;
      // Subtle air drag only horizontally at extreme speeds
      p.vx *= 1 - 0.1 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Soft energy wall bounce (forgiving & tactile!)
      if (p.x < -WALL_X + p.radius) {
        p.x = -WALL_X + p.radius;
        p.vx = Math.abs(p.vx) * 0.82 + 45;
        if (this.state === 'playing') {
          this.sound.playBounce();
          this._spawnBurst(p.x, p.y, '#4de2c2', 7, 110);
        }
      } else if (p.x > WALL_X - p.radius) {
        p.x = WALL_X - p.radius;
        p.vx = -Math.abs(p.vx) * 0.82 - 45;
        if (this.state === 'playing') {
          this.sound.playBounce();
          this._spawnBurst(p.x, p.y, '#4de2c2', 7, 110);
        }
      }

      // Check barrier gate collisions
      for (const b of this.barriers) {
        if (
          p.x + p.radius > b.x &&
          p.x - p.radius < b.x + b.w &&
          p.y + p.radius > b.y - b.h / 2 &&
          p.y - p.radius < b.y + b.h / 2
        ) {
          // Deflect cleanly instead of cheap instant death — costs combo & momentum!
          if (p.vy < 0 && p.y > b.y) {
            p.y = b.y + b.h / 2 + p.radius;
            p.vy = Math.abs(p.vy) * 0.45 + 90;
          } else {
            p.y = b.y - b.h / 2 - p.radius;
            p.vy = -Math.abs(p.vy) * 0.5 - 60;
          }
          if (this.state === 'playing') {
            this.combo = 1;
            this.shake = this.reducedMotion ? 0 : 6;
            this.sound.playShatter();
            this._spawnBurst(p.x, p.y, '#ff6b6b', 10, 140);
            this._addText(p.x, p.y - 18, 'BLOCKED', '#ff8f8f', 0.9);
          }
        }
      }
    }

    // Collect shards
    for (const s of this.pickups) {
      if (s.collected) continue;
      if (Math.hypot(p.x - s.x, p.y - s.y) <= 28) {
        s.collected = true;
        if (this.state === 'playing') {
          this.shards++;
          this.score += 40 * this.combo;
          this.sound.playShard(this.combo);
          this._spawnBurst(s.x, s.y, '#ffe08a', 9, 130);
        }
      }
    }

    // Update trail
    this.trail.push({ x: p.x, y: p.y, sweet: p.sweetSpot });
    if (this.trail.length > MAX_TRAIL) this.trail.shift();

    // Update camera smoothly with look-ahead
    const targetCamY = p.y - 155;
    this.cameraY = lerp(this.cameraY, targetCamY, clamp(dt * 5.8, 0, 1));
    const speed = Math.hypot(p.vx, p.vy);
    const targetZoom = clamp(1 - (speed - 450) * 0.00022, 0.9, 1.02);
    this.cameraZoom = lerp(this.cameraZoom, this.reducedMotion ? 1 : targetZoom, clamp(dt * 3, 0, 1));

    // Playing state progression: altitude, sectors, ghost, storm, victory
    if (this.state === 'playing') {
      this.alt = Math.max(0, -p.y / PX_PER_METER);
      if (this.alt > this.maxAlt) {
        const gain = this.alt - this.maxAlt;
        this.maxAlt = this.alt;
        this.score += gain * (1.2 + this.combo * 0.12);
      }

      // Check Best Altitude marker crossing
      if (!this.hasPassedBest && this.bestAlt > 20 && this.maxAlt >= this.bestAlt) {
        this.hasPassedBest = true;
        this.sound.playNewBest();
        this._spawnBurst(p.x, p.y, '#ffffff', 22, 230);
        this._addText(p.x, p.y - 34, `NEW BEST ${Math.round(this.bestAlt)}m!`, '#ffe08a', 1.18);
      }

      // Check Sector transition banner
      const sec = getSectorForAltitude(this.maxAlt);
      if (sec.id !== this.lastSectorId) {
        this.lastSectorId = sec.id;
        this.sound.playSector();
        this.cb.onSector?.(sec);
      }

      // Check Summit Victory at 1200m
      if (!this.crossedSummit && !this.overdrive && this.maxAlt >= SUMMIT_ALT) {
        this.crossedSummit = true;
        this.state = 'victory';
        this.inputHeld = false;
        this.sound.playVictory();
        this._spawnBurst(p.x, p.y, '#ffd166', 36, 300);
        this._spawnBurst(p.x, p.y, '#4de2c2', 24, 240);
        this.cb.onVictory?.({
          alt: Math.round(this.maxAlt),
          score: Math.round(this.score),
          time: this.runTime,
          perfects: this.perfects,
          maxCombo: this.maxCombo,
          shards: this.shards,
          ghost: this.ghostRun.slice(),
        });
        this._pushHUD(true);
        return;
      }

      // Record ghost samples
      this.ghostSampleTimer += dt;
      if (this.ghostSampleTimer >= 0.1 && this.ghostRun.length < MAX_GHOST_SAMPLES) {
        this.ghostSampleTimer = 0;
        this.ghostRun.push([
          Math.round(this.runTime * 100) / 100,
          Math.round(p.x),
          Math.round(p.y),
        ]);
      }

      // Rising Eclipse Storm (forgiving early, relentless late!)
      const modeMult = this.mode === 'chaos' ? 1.65 : 1;
      const diff = clamp(this.maxAlt / SUMMIT_ALT, 0, 1.4);
      const baseRise = lerp(34, 152, Math.pow(diff, 0.9)) * modeMult;
      const graceSlow = this.runTime < 4 ? 0.55 : 1;
      this.stormY -= baseRise * graceSlow * dt;

      // Rubber-band storm so it always stays menacingly within reach when soaring fast
      const maxLag = this.mode === 'chaos' ? 460 : lerp(680, 490, clamp(diff, 0, 1));
      if (this.stormY - p.y > maxLag) {
        this.stormY = lerp(this.stormY, p.y + maxLag, clamp(dt * 1.4, 0, 1));
      }

      // Check proximity vignette
      const distToStorm = clamp(1 - (this.stormY - p.y) / 300, 0, 1);
      this.cb.onStormProximity?.(distToStorm);

      // Death condition: swallowed by Eclipse Storm
      if (p.y > this.stormY + 12) {
        this._triggerGameOver();
        return;
      }
    }

    this._generateAhead();
    this._pruneBehind();
    this._updateParticles(dt);

    // Throttled HUD updates (max ~15Hz for silky DOM performance)
    if (this.time - this.lastHUDPush > 0.066) {
      this._pushHUD(false);
    }
  }

  _triggerGameOver() {
    this.state = 'gameover';
    this.inputHeld = false;
    this.player.alive = false;
    this.shake = this.reducedMotion ? 0 : 12;
    this.sound.playDeath();
    this._spawnBurst(this.player.x, this.player.y, '#ff6b57', 28, 250);
    this.cb.onStormProximity?.(0);
    this.cb.onGameOver?.({
      alt: Math.round(this.maxAlt),
      score: Math.round(this.score),
      perfects: this.perfects,
      maxCombo: this.maxCombo,
      shards: this.shards,
      mode: this.mode,
      overdrive: this.overdrive,
      ghost: this.ghostRun.slice(),
    });
    this._pushHUD(true);
  }

  _pruneBehind() {
    const cullY = Math.max(this.stormY, this.cameraY + 600) + 220;
    if (this.anchors.length > 24) {
      this.anchors = this.anchors.filter((a) => a.y < cullY);
    }
    if (this.pickups.length > 30) {
      this.pickups = this.pickups.filter((s) => !s.collected && s.y < cullY);
    }
    if (this.barriers.length > 16) {
      this.barriers = this.barriers.filter((b) => b.y < cullY);
    }
  }

  _spawnBurst(x, y, color, count = 10, speed = 150) {
    if (this.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.2 + Math.random() * 3.4,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.32,
        color,
      });
    }
  }

  _addText(x, y, text, color = '#ffe08a', scale = 1) {
    if (this.texts.length >= MAX_TEXTS) this.texts.shift();
    this.texts.push({ x, y, text, color, scale, life: 0, maxLife: 0.85 });
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 1 - 2.4 * dt;
      pt.vy *= 1 - 2.4 * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life += dt;
      t.y -= 44 * dt;
      if (t.life >= t.maxLife) {
        this.texts.splice(i, 1);
      }
    }
  }

  _pushHUD(force = false) {
    if (!force && this.state === 'title') return;
    this.lastHUDPush = this.time;
    const sec = getSectorForAltitude(this.maxAlt);
    this.cb.onHUD?.({
      state: this.state,
      alt: Math.round(this.maxAlt),
      score: Math.round(this.score),
      shards: this.shards,
      combo: this.combo,
      sector: sec,
      overdrive: this.overdrive,
      bestAlt: this.bestAlt,
      launches: this.launches,
      runTime: this.runTime,
    });
  }

  _getGhostPos() {
    if (!this.showGhost || this.state !== 'playing' || this.bestGhost.length < 2) return null;
    const t = this.runTime;
    const last = this.bestGhost[this.bestGhost.length - 1];
    if (t >= last[0]) return null;
    const idx = clamp(Math.floor(t / 0.1), 0, this.bestGhost.length - 2);
    const a = this.bestGhost[idx];
    const b = this.bestGhost[idx + 1];
    const span = Math.max(0.001, b[0] - a[0]);
    const lt = clamp((t - a[0]) / span, 0, 1);
    return {
      x: lerp(a[1], b[1], lt),
      y: lerp(a[2], b[2], lt),
    };
  }

  _render() {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const pal = getPaletteAtAltitude(this.maxAlt);

    // 1. Dynamic atmospheric sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, rgb(pal.skyTop));
    sky.addColorStop(0.55, rgb(pal.skyMid));
    sky.addColorStop(1, rgb(pal.skyBot));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 2. Parallax starfield
    if (pal.starAlpha > 0.05) {
      for (const s of this.stars) {
        const twinkle = this.reducedMotion ? 0.85 : 0.65 + Math.sin(this.time * 2.2 + s.twinkle) * 0.35;
        const sx = (s.x * 0.5 + 0.5) * w;
        const sy = ((s.y * h - this.cameraY * s.parallax) % h + h) % h;
        ctx.fillStyle = `rgba(255, 250, 240, ${(pal.starAlpha * twinkle * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Soft geometric sun disc (descends subtly as you climb toward space)
    const sunX = w * 0.5;
    const sunY = h * clamp(0.68 + (-this.cameraY * 0.00018), 0.55, 1.05);
    const sunR = Math.min(w, h) * 0.2;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 2.2);
    sunHalo.addColorStop(0, rgb(pal.sunColor, 0.32));
    sunHalo.addColorStop(1, rgb(pal.sunColor, 0));
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgb(pal.sunColor, 0.16);
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // 4. Distant parallax mountain silhouettes near bottom (fade away as you soar high)
    const mFade = clamp(1 - this.maxAlt / 420, 0, 1);
    if (mFade > 0.02) {
      const mOffset = clamp(this.maxAlt * 0.55, 0, 260);
      this._drawMountainLayer(ctx, w, h, h - 100 + mOffset, 68, 0.0045, 0.3, rgb(pal.mountainFar, mFade * 0.65));
      this._drawMountainLayer(ctx, w, h, h - 55 + mOffset * 1.15, 52, 0.0068, 1.9, rgb(pal.mountainNear, mFade * 0.85));
    }

    // 5. Enter World Space transform
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const scale = this.worldScale * this.cameraZoom;

    ctx.save();
    ctx.translate(w * 0.5 + shakeX, h * 0.56 + shakeY);
    ctx.scale(scale, scale);
    ctx.translate(0, -this.cameraY);

    // Subtle corridor energy walls
    const wallTop = this.cameraY - h / scale;
    const wallBot = this.cameraY + h / scale;
    const wallAlpha = this.highContrast ? 0.45 : 0.16;
    ctx.strokeStyle = `rgba(255, 248, 232, ${wallAlpha})`;
    ctx.lineWidth = this.highContrast ? 3 : 2;
    ctx.setLineDash([12, 16]);
    ctx.beginPath();
    ctx.moveTo(-WALL_X, wallTop);
    ctx.lineTo(-WALL_X, wallBot);
    ctx.moveTo(WALL_X, wallTop);
    ctx.lineTo(WALL_X, wallBot);
    ctx.stroke();
    ctx.setLineDash([]);

    // Best Altitude Line inside world
    if (this.bestAlt > 10) {
      const bestY = -this.bestAlt * PX_PER_METER;
      if (bestY > wallTop && bestY < wallBot) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 224, 138, 0.52)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(-WALL_X + 12, bestY);
        ctx.lineTo(WALL_X - 12, bestY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 232, 166, 0.85)';
        ctx.font = '700 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`BEST ${Math.round(this.bestAlt)}m`, WALL_X - 14, bestY - 6);
        ctx.restore();
      }
    }

    // Summit Gate at 1200m
    const summitY = -SUMMIT_ALT * PX_PER_METER;
    if (summitY > wallTop - 100 && summitY < wallBot + 100) {
      ctx.save();
      const gateGrad = ctx.createLinearGradient(-WALL_X, summitY, WALL_X, summitY);
      gateGrad.addColorStop(0, 'rgba(77, 226, 194, 0.15)');
      gateGrad.addColorStop(0.5, 'rgba(255, 232, 150, 0.95)');
      gateGrad.addColorStop(1, 'rgba(77, 226, 194, 0.15)');
      ctx.strokeStyle = gateGrad;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-WALL_X, summitY);
      ctx.lineTo(WALL_X, summitY);
      ctx.stroke();
      ctx.fillStyle = '#fff5d0';
      ctx.font = '800 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('▲ SUMMIT · 1200m ▲', 0, summitY - 14);
      ctx.restore();
    }

    // Subtle start horizon marker
    if (0 > wallTop && 0 < wallBot) {
      ctx.strokeStyle = 'rgba(255, 244, 222, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-120, 18);
      ctx.lineTo(120, 18);
      ctx.stroke();
    }

    // Barrier Gates
    for (const b of this.barriers) {
      if (b.y < wallTop - 60 || b.y > wallBot + 60) continue;
      ctx.save();
      ctx.fillStyle = this.highContrast ? '#ff4d6d' : 'rgba(18, 22, 36, 0.85)';
      ctx.strokeStyle = 'rgba(255, 110, 120, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y - b.h / 2, b.w, b.h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Shard Pickups
    for (const s of this.pickups) {
      if (s.collected || s.y < wallTop - 40 || s.y > wallBot + 40) continue;
      const bobY = s.y + Math.sin(this.time * 3.4 + s.bob) * 4;
      ctx.save();
      ctx.translate(s.x, bobY);
      ctx.fillStyle = 'rgba(255, 214, 102, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 9);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fffdf5';
      ctx.beginPath();
      ctx.moveTo(0, -4.5);
      ctx.lineTo(3, 0);
      ctx.lineTo(0, 4.5);
      ctx.lineTo(-3, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Nearest latchable anchor highlight (pre-latch reticle)
    const candidate = this.player.tetherId === null ? this._findBestAnchor() : null;

    // Anchors
    for (const a of this.anchors) {
      if (a.broken || a.y < wallTop - 80 || a.y > wallBot + 80) continue;
      this._drawAnchor(ctx, a, pal, candidate && candidate.id === a.id);
    }

    // Ghost Runner from best run
    const ghost = this._getGhostPos();
    if (ghost) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = '#fff5d0';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff5d0';
      ctx.font = '700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BEST', ghost.x, ghost.y - 15);
      ctx.restore();
    }

    // Pre-latch targeting guide line
    if (candidate && this.state === 'playing') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(this.player.x, this.player.y);
      ctx.lineTo(candidate.x, candidate.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Active Tether + Trajectory Preview Arc
    if (this.player.tetherId !== null) {
      const anchor = this.anchors.find((a) => a.id === this.player.tetherId);
      if (anchor) {
        const p = this.player;
        const tetherColor = p.sweetSpot ? '#ffe08a' : p.boosted ? '#66ffda' : 'rgba(255, 248, 232, 0.85)';

        // Sweet-spot upward arc indicator around anchor
        const thresh = this._getSweetSpotThreshold();
        const halfCone = Math.acos(clamp(thresh, 0, 1));
        ctx.save();
        ctx.strokeStyle = p.sweetSpot ? 'rgba(255, 224, 138, 0.72)' : 'rgba(255, 248, 232, 0.24)';
        ctx.lineWidth = p.sweetSpot ? 3.5 : 2;
        // Draw the target launch sector arc directly above the anchor
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, p.orbitRadius + 10, -Math.PI / 2 - halfCone, -Math.PI / 2 + halfCone);
        ctx.stroke();
        ctx.restore();

        // Tether line
        ctx.strokeStyle = tetherColor;
        ctx.lineWidth = p.sweetSpot ? 3.4 : 2.4;
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        // Dotted launch trajectory preview!
        const tx = -Math.sin(p.orbitAngle) * p.orbitDir;
        const ty = Math.cos(p.orbitAngle) * p.orbitDir;
        const boostMult = (p.sweetSpot ? 1.2 : 1.0) * (p.boosted ? 1.24 : 1.0);
        const speed = clamp(p.orbitSpeed * boostMult, 390, 790);
        const vx = tx * speed;
        const vy = ty * speed;
        const grav = 620;

        for (let i = 1; i <= 7; i++) {
          const dt = i * 0.065;
          const px = p.x + vx * dt;
          const py = p.y + vy * dt + 0.5 * grav * dt * dt;
          const alpha = (1 - i / 8) * (p.sweetSpot ? 0.92 : 0.45);
          ctx.fillStyle = p.sweetSpot ? `rgba(255, 224, 138, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, p.sweetSpot ? 4.2 - i * 0.3 : 3 - i * 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Ribbon Trail
    if (this.trail.length > 2) {
      for (let i = 1; i < this.trail.length; i++) {
        const a = this.trail[i - 1];
        const b = this.trail[i];
        const t = i / this.trail.length;
        ctx.strokeStyle = b.sweet
          ? `rgba(255, 214, 102, ${t * 0.72})`
          : this.overdrive
            ? `rgba(77, 226, 194, ${t * 0.65})`
            : `rgba(255, 244, 224, ${t * 0.52})`;
        ctx.lineWidth = Math.max(1.2, t * (this.player.radius * 1.45));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Player Orb
    if (this.player.alive) {
      const p = this.player;
      const glowColor = p.sweetSpot ? 'rgba(255, 209, 102, 0.42)' : p.boosted ? 'rgba(77, 226, 194, 0.42)' : 'rgba(255, 246, 224, 0.28)';
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * (p.sweetSpot ? 2.4 : 1.9), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.sweetSpot ? '#ffe28a' : '#fffaf0';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.sweetSpot ? '#ff7b54' : p.boosted ? '#4de2c2' : '#ffb347';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 0.48, 0, Math.PI * 2);
      ctx.fill();
    }

    // Particles
    for (const pt of this.particles) {
      const alpha = 1 - pt.life / pt.maxLife;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating Callout Texts
    for (const ft of this.texts) {
      const alpha = clamp(1 - ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = `900 ${Math.round(14 * ft.scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // Rising Eclipse Storm Wave
    if (this.state !== 'title') {
      this._drawStorm(ctx, wallBot + 160, pal);
    }

    ctx.restore(); // end world transform
    ctx.restore(); // end dpr transform
  }

  _drawAnchor(ctx, a, pal, isTarget) {
    ctx.save();
    let alpha = 1;
    if (a.type === 'phase' && !a.phaseActive) {
      alpha = 0.24;
    }
    ctx.globalAlpha = alpha;

    // Mover rail track
    if (a.type === 'mover') {
      ctx.strokeStyle = 'rgba(77, 226, 194, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(clamp(a.baseX - a.moveAmp, -WALL_X + 46, WALL_X - 46), a.y);
      ctx.lineTo(clamp(a.baseX + a.moveAmp, -WALL_X + 46, WALL_X - 46), a.y);
      ctx.stroke();
    }

    let accent = rgb(pal.anchorAccent);
    if (a.type === 'crumble') accent = '#ff8a5b';
    else if (a.type === 'mover') accent = '#4de2c2';
    else if (a.type === 'boost') accent = '#66ffda';
    else if (a.type === 'phase') accent = '#c792ff';

    const r = a.radius + a.pulse * 6;

    // Target lock-on soft ring
    if (isTarget) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = alpha * 0.72;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r + 14 + Math.sin(this.time * 8) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = alpha;
    }

    // Outer ambient ring
    ctx.fillStyle = isTarget ? 'rgba(255, 240, 200, 0.16)' : 'rgba(255, 248, 238, 0.08)';
    ctx.beginPath();
    ctx.arc(a.x, a.y, r + 7, 0, Math.PI * 2);
    ctx.fill();

    // Main ring
    ctx.strokeStyle = accent;
    ctx.lineWidth = this.highContrast ? 3.5 : 2.6;
    if (a.type === 'phase') ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crumble fuse arc
    if (a.type === 'crumble' && a.used) {
      const left = clamp(1 - a.fuse / a.fuseMax, 0, 1);
      ctx.strokeStyle = '#fff5e6';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      ctx.stroke();
    }

    // Core dot
    ctx.fillStyle = rgb(pal.anchor);
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.type === 'boost' ? 7.5 : 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Boost chevron hint
    if (a.type === 'boost') {
      ctx.strokeStyle = '#66ffda';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x - 5, a.y - r - 8);
      ctx.lineTo(a.x, a.y - r - 14);
      ctx.lineTo(a.x + 5, a.y - r - 8);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawStorm(ctx, bottomY, pal) {
    const sy = this.stormY;
    const span = 900;
    const step = 45;

    ctx.save();
    // Glowing danger crest gradient above the dark storm wall
    const glow = ctx.createLinearGradient(0, sy - 75, 0, sy + 20);
    glow.addColorStop(0, rgb(pal.stormEdge, 0));
    glow.addColorStop(1, rgb(pal.stormEdge, this.mode === 'chaos' ? 0.52 : 0.34));
    ctx.fillStyle = glow;
    ctx.fillRect(-span, sy - 75, span * 2, 95);

    // Waving Eclipse silhouette
    ctx.fillStyle = rgb(pal.stormTop, 0.96);
    ctx.beginPath();
    ctx.moveTo(-span, bottomY);
    for (let x = -span; x <= span; x += step) {
      const wave =
        Math.sin(x * 0.015 + this.stormWavePhase) * 8 +
        Math.cos(x * 0.032 - this.stormWavePhase * 0.7) * 5;
      ctx.lineTo(x, sy + wave);
    }
    ctx.lineTo(span, bottomY);
    ctx.closePath();
    ctx.fill();

    // Crisp rim line
    ctx.strokeStyle = rgb(pal.stormEdge, 0.9);
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = -span; x <= span; x += step) {
      const wave =
        Math.sin(x * 0.015 + this.stormWavePhase) * 8 +
        Math.cos(x * 0.032 - this.stormWavePhase * 0.7) * 5;
      if (x === -span) ctx.moveTo(x, sy + wave);
      else ctx.lineTo(x, sy + wave);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawMountainLayer(ctx, w, h, baseY, amp, freq, phase, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 24) {
      const y =
        baseY -
        Math.abs(Math.sin(x * freq + phase)) * amp -
        Math.sin(x * freq * 2.1 + phase * 1.4) * (amp * 0.25);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }
}
