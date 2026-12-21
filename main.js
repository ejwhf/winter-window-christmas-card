(() => {
  'use strict';

  /* -------------------------------------------------------------
   * Curated presets (drawn from 圣诞祝福语合集.md)
   * ----------------------------------------------------------- */
  const PRESETS = {
    lover: {
      to: '亲爱的你：',
      msg: '雪落下来的时候，世界很安静，我很想你。\n愿这一整个冬夜的灯火，都替我拥抱你。',
      secret: '其实，我最想收到的圣诞礼物一直是你',
      from: '—— 想你的人 · 2026.12.25'
    },
    longDistance: {
      to: '远方的你：',
      msg: '隔着很远的距离，我们在同一片冬夜里想着彼此。\n把今晚的星光擦亮发给你，就当我在你身边。',
      secret: '这一程有多远，下次见面的拥抱就有多紧',
      from: '—— 隔着屏幕抱抱你 · 2026.12.25'
    },
    crush: {
      to: '给特别的你：',
      msg: '不是每个节日都会想起谁，可今晚我想起了你。\n如果恰好也有空，要不要一起去看灯？',
      secret: '圣诞快乐。这四个字，我只想第一个发给你',
      from: '—— 某个偷偷想你的人 · 2026.12.25'
    },
    friend: {
      to: '致亲爱的老友：',
      msg: '一年到头，谢谢你一直都在。\n愿你的冬天有暖气、有热饭、有人等你回家。',
      secret: '下一次见面，热红酒和火锅我请',
      from: '—— 你的好朋友 · 2026.12.25'
    }
  };

  /* -------------------------------------------------------------
   * DOM references
   * ----------------------------------------------------------- */
  const stage = document.getElementById('card-stage');
  const sceneImg = document.getElementById('scene-img');
  const ambientCanvas = document.getElementById('ambient-canvas');
  const fogCanvas = document.getElementById('fog-canvas');
  const dropletCanvas = document.getElementById('droplet-canvas');
  const breathBloom = document.getElementById('breath-bloom');

  const msgToEl = document.getElementById('msg-to');
  const msgBodyEl = document.getElementById('msg-body');
  const msgFromEl = document.getElementById('msg-from');
  const secretTextEl = document.getElementById('secret-text');

  const wipeHint = document.getElementById('wipe-hint');
  const progressPill = document.getElementById('progress-pill');
  const progressNum = document.getElementById('progress-num');

  const btnAudio = document.getElementById('btn-audio');
  const btnCustomize = document.getElementById('btn-customize');
  const btnBreath = document.getElementById('btn-breath');
  const btnClear = document.getElementById('btn-clear');
  const btnSave = document.getElementById('btn-save');

  const customBackdrop = document.getElementById('custom-backdrop');
  const customDrawer = document.getElementById('custom-drawer');
  const btnCloseDrawer = document.getElementById('btn-close-drawer');
  const customForm = document.getElementById('custom-form');
  const inputTo = document.getElementById('input-to');
  const inputMsg = document.getElementById('input-msg');
  const inputSecret = document.getElementById('input-secret');
  const inputFrom = document.getElementById('input-from');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const presetChips = Array.from(document.querySelectorAll('.preset-chip'));

  const exportModal = document.getElementById('export-modal');
  const exportPreview = document.getElementById('export-preview');
  const btnCloseExport = document.getElementById('btn-close-export');
  const btnDownloadImg = document.getElementById('btn-download-img');
  const toastEl = document.getElementById('toast');

  const ambCtx = ambientCanvas.getContext('2d');
  const fogCtx = fogCanvas.getContext('2d');
  const dropCtx = dropletCanvas.getContext('2d');

  /* -------------------------------------------------------------
   * State
   * ----------------------------------------------------------- */
  const REVEAL_THRESHOLD = 0.38;
  const REFOG_REWIPE_THRESHOLD = 0.42;
  const GRID_COLS = 48;
  const GRID_ROWS = 85;
  const ACTIVE_X0 = 0.08;
  const ACTIVE_X1 = 0.92;
  const ACTIVE_Y0 = 0.12;
  const ACTIVE_Y1 = 0.86;
  const MAX_DROPLETS = 65;

  let width = 375;
  let height = 667;
  let dpr = 1;

  // 'frosted' | 'revealed' | 'refogged'
  let cardState = 'frosted';
  let hasStartedWiping = false;
  let isPointerDown = false;
  let lastPt = null;
  let lastMoveTime = 0;
  let clearedRatio = 0;
  let clearGrid = new Float32Array(GRID_COLS * GRID_ROWS);
  let totalActiveCells = 1;

  let frostImg = new Image();
  let frostReady = false;
  let lastDownloadUrl = null;
  let refogAnim = null;
  let clearAnim = null;
  let droplets = [];
  let snowflakes = [];
  let bokehOrbs = [];
  let toastTimer = null;

  let copyData = { ...PRESETS.lover };

  /* -------------------------------------------------------------
   * Utilities
   * ----------------------------------------------------------- */
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function showToast(text, ms = 2400) {
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), ms);
  }

  function drawCover(ctx, img, targetW, targetH, alpha = 1) {
    if (!img || !img.naturalWidth) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(targetW / iw, targetH / ih);
    const sw = targetW / scale;
    const sh = targetH / scale;
    const sx = (iw - sw) * 0.5;
    const sy = (ih - sh) * 0.5;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
    ctx.restore();
  }

  function computeActiveCells() {
    let count = 0;
    const c0 = Math.floor(GRID_COLS * ACTIVE_X0);
    const c1 = Math.ceil(GRID_COLS * ACTIVE_X1);
    const r0 = Math.floor(GRID_ROWS * ACTIVE_Y0);
    const r1 = Math.ceil(GRID_ROWS * ACTIVE_Y1);
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) count++;
    }
    totalActiveCells = Math.max(1, count);
  }

  function recalcClearedRatio() {
    const c0 = Math.floor(GRID_COLS * ACTIVE_X0);
    const c1 = Math.ceil(GRID_COLS * ACTIVE_X1);
    const r0 = Math.floor(GRID_ROWS * ACTIVE_Y0);
    const r1 = Math.ceil(GRID_ROWS * ACTIVE_Y1);
    let sum = 0;
    for (let r = r0; r < r1; r++) {
      const rowOffset = r * GRID_COLS;
      for (let c = c0; c < c1; c++) {
        sum += clearGrid[rowOffset + c];
      }
    }
    clearedRatio = clamp(sum / totalActiveCells, 0, 1);
    return clearedRatio;
  }

  function stampCoverageGrid(x, y, radius, strength) {
    const cx = (x / width) * GRID_COLS;
    const cy = (y / height) * GRID_ROWS;
    const rx = (radius / width) * GRID_COLS;
    const ry = (radius / height) * GRID_ROWS;
    const minC = Math.max(0, Math.floor(cx - rx));
    const maxC = Math.min(GRID_COLS - 1, Math.ceil(cx + rx));
    const minR = Math.max(0, Math.floor(cy - ry));
    const maxR = Math.min(GRID_ROWS - 1, Math.ceil(cy + ry));

    for (let r = minR; r <= maxR; r++) {
      const dy = (r + 0.5 - cy) / ry;
      const dy2 = dy * dy;
      if (dy2 >= 1) continue;
      const rowOffset = r * GRID_COLS;
      for (let c = minC; c <= maxC; c++) {
        const dx = (c + 0.5 - cx) / rx;
        const d2 = dx * dx + dy2;
        if (d2 >= 1) continue;
        const falloff = (1 - d2) * strength;
        const idx = rowOffset + c;
        clearGrid[idx] = Math.min(1, clearGrid[idx] + falloff * 0.65);
      }
    }
  }

  function applyCopy(data) {
    copyData = {
      to: (data.to || '').trim() || PRESETS.lover.to,
      msg: (data.msg || '').trim() || PRESETS.lover.msg,
      secret: (data.secret || '').trim() || PRESETS.lover.secret,
      from: (data.from || '').trim() || PRESETS.lover.from
    };
    msgToEl.textContent = copyData.to;
    msgBodyEl.textContent = copyData.msg;
    msgFromEl.textContent = copyData.from;
    secretTextEl.textContent = copyData.secret;
  }

  function loadCopyFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (!params.has('to') && !params.has('msg') && !params.has('secret') && !params.has('from')) {
        applyCopy(PRESETS.lover);
        return;
      }
      applyCopy({
        to: params.get('to') || PRESETS.lover.to,
        msg: params.get('msg') || PRESETS.lover.msg,
        secret: params.get('secret') || PRESETS.lover.secret,
        from: params.get('from') || PRESETS.lover.from
      });
    } catch (_) {
      applyCopy(PRESETS.lover);
    }
  }

  /* -------------------------------------------------------------
   * Procedural Web Audio Winter Soundscape (enabled by default;
   * unlocks seamlessly on first gesture when browser blocks autoplay)
   * ----------------------------------------------------------- */
  const sound = {
    ctx: null,
    master: null,
    enabled: true,
    autoUnlockBound: false,
    wxUnlockBound: false,
    unlockHandler: null,
    musicTimer: null,
    noteIdx: 0,
    wipeGain: null,
    wipeFilter: null,
    noiseBuffer: null,
    // Gentle F-major / pentatonic music-box lullaby notes (Hz)
    melody: [
      523.25, 659.25, 783.99, 698.46, 587.33, 659.25, 523.25, 0,
      440.00, 523.25, 659.25, 587.33, 523.25, 440.00, 392.00, 0,
      349.23, 440.00, 523.25, 659.25, 587.33, 523.25, 440.00, 523.25,
      587.33, 698.46, 659.25, 523.25, 392.00, 440.00, 523.25, 0
    ],

    ensureContext() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.ctx.addEventListener('statechange', () => {
        if (this.enabled && this.ctx && this.ctx.state === 'running') {
          this.unbindAutoUnlock();
          if (!this.musicTimer) this.startMusicBox();
        }
      });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);

      // Shared soft white-noise buffer for wiping & breath whoosh
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      // Continuous glass-wiping whisper node (gain 0 when idle)
      const wipeSrc = this.ctx.createBufferSource();
      wipeSrc.buffer = this.noiseBuffer;
      wipeSrc.loop = true;
      this.wipeFilter = this.ctx.createBiquadFilter();
      this.wipeFilter.type = 'bandpass';
      this.wipeFilter.frequency.value = 950;
      this.wipeFilter.Q.value = 1.6;
      this.wipeGain = this.ctx.createGain();
      this.wipeGain.gain.value = 0;
      wipeSrc.connect(this.wipeFilter);
      this.wipeFilter.connect(this.wipeGain);
      this.wipeGain.connect(this.master);
      wipeSrc.start();
      return true;
    },

    tryAutoStart() {
      if (!this.enabled) return;
      btnAudio.setAttribute('aria-pressed', 'true');
      if (!this.ensureContext()) {
        this.enabled = false;
        btnAudio.setAttribute('aria-pressed', 'false');
        return;
      }
      if (this.ctx.state === 'running') {
        this.unbindAutoUnlock();
        if (!this.musicTimer) this.startMusicBox();
      } else {
        this.bindAutoUnlock();
        this.ctx.resume().then(() => {
          if (this.enabled && this.ctx && this.ctx.state === 'running') {
            this.unbindAutoUnlock();
            if (!this.musicTimer) this.startMusicBox();
          }
        }).catch(() => {});
      }
    },

    bindAutoUnlock() {
      if (!this.wxUnlockBound) {
        this.wxUnlockBound = true;
        document.addEventListener('WeixinJSBridgeReady', () => this.tryAutoStart(), { once: true });
      }
      if (this.autoUnlockBound) return;
      this.autoUnlockBound = true;
      this.unlockHandler = (ev) => {
        if (!this.enabled) {
          this.unbindAutoUnlock();
          return;
        }
        // Let the user's first tap on the speaker button cleanly mute
        if (ev && ev.target && ev.target.closest && ev.target.closest('#btn-audio')) {
          return;
        }
        this.ensureContext();
        if (this.ctx && this.ctx.state === 'running') {
          this.unbindAutoUnlock();
          if (!this.musicTimer) this.startMusicBox();
        } else if (this.ctx) {
          this.ctx.resume().then(() => {
            if (this.enabled && this.ctx && this.ctx.state === 'running') {
              this.unbindAutoUnlock();
              if (!this.musicTimer) this.startMusicBox();
            }
          }).catch(() => {});
        }
      };
      window.addEventListener('pointerdown', this.unlockHandler, { capture: true, passive: true });
      window.addEventListener('touchstart', this.unlockHandler, { capture: true, passive: true });
      window.addEventListener('keydown', this.unlockHandler, { capture: true, passive: true });
    },

    unbindAutoUnlock() {
      if (!this.autoUnlockBound) return;
      this.autoUnlockBound = false;
      if (this.unlockHandler) {
        window.removeEventListener('pointerdown', this.unlockHandler, { capture: true });
        window.removeEventListener('touchstart', this.unlockHandler, { capture: true });
        window.removeEventListener('keydown', this.unlockHandler, { capture: true });
      }
    },

    toggle() {
      if (!this.enabled) {
        if (!this.ensureContext()) {
          showToast('当前浏览器不支持音效');
          return;
        }
        this.enabled = true;
        btnAudio.setAttribute('aria-pressed', 'true');
        this.unbindAutoUnlock();
        if (this.ctx.state === 'running') {
          this.startMusicBox();
        } else {
          this.ctx.resume().then(() => {
            if (this.enabled && !this.musicTimer) this.startMusicBox();
          }).catch(() => {});
        }
        showToast('冬夜八音盒已开启');
      } else {
        this.enabled = false;
        btnAudio.setAttribute('aria-pressed', 'false');
        this.unbindAutoUnlock();
        this.stopMusicBox();
        this.setWipeLevel(0);
      }
    },

    startMusicBox() {
      this.stopMusicBox();
      const tick = () => {
        if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
        const freq = this.melody[this.noteIdx % this.melody.length];
        this.noteIdx++;
        if (freq > 0) this.playBellNote(freq, 0.085, 1.85);
      };
      tick();
      this.musicTimer = setInterval(tick, 860);
    },

    stopMusicBox() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    },

    playBellNote(freq, vol, dur) {
      if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, now);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, now);

      const g2 = this.ctx.createGain();
      g2.gain.value = 0.22;

      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(vol, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc1.connect(g);
      osc2.connect(g2);
      g2.connect(g);
      g.connect(this.master);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + dur + 0.04);
      osc2.stop(now + dur + 0.04);
    },

    setWipeLevel(level) {
      if (!this.ctx || !this.wipeGain) return;
      const target = this.enabled ? clamp(level, 0, 1) * 0.14 : 0;
      const now = this.ctx.currentTime;
      this.wipeGain.gain.cancelScheduledValues(now);
      this.wipeGain.gain.setTargetAtTime(target, now, 0.05);
      if (this.wipeFilter) {
        this.wipeFilter.frequency.setTargetAtTime(780 + clamp(level, 0, 1) * 650, now, 0.08);
      }
    },

    playRevealChime() {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const chord = [349.23, 440.00, 523.25, 659.25, 783.99];
      chord.forEach((f, i) => {
        setTimeout(() => this.playBellNote(f, 0.11, 2.4), i * 115);
      });
    },

    playBreathWhoosh() {
      if (!this.enabled || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(280, now);
      filter.frequency.exponentialRampToValueAtTime(680, now + 0.45);
      filter.frequency.exponentialRampToValueAtTime(180, now + 1.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.32);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(now);
      src.stop(now + 1.55);
    },

    playDropPlink() {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1320 + Math.random() * 480, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.09);
      g.gain.setValueAtTime(0.028, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.11);
    }
  };

  /* -------------------------------------------------------------
   * Ambient snow & breathing golden bokeh
   * ----------------------------------------------------------- */
  function initAmbient() {
    snowflakes = [];
    for (let i = 0; i < 58; i++) {
      const z = 0.3 + Math.random() * 0.95;
      snowflakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: (1.0 + Math.random() * 2.1) * z,
        vy: (16 + Math.random() * 22) * z,
        drift: 8 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.22 + z * 0.42
      });
    }

    const orbPositions = [
      [0.28, 0.39, 34],
      [0.74, 0.36, 40],
      [0.48, 0.49, 44],
      [0.36, 0.56, 30],
      [0.64, 0.53, 36],
      [0.22, 0.52, 26],
      [0.54, 0.41, 28]
    ];
    bokehOrbs = orbPositions.map(([nx, ny, baseR], i) => ({
      nx,
      ny,
      r: baseR,
      phase: i * 1.15,
      speed: 0.55 + Math.random() * 0.45,
      hue: i % 2 === 0 ? '246, 185, 94' : '255, 228, 160'
    }));
  }

  function renderAmbient(dt, t) {
    ambCtx.clearRect(0, 0, width, height);

    // Subtle breathing warm bokeh aligned to streetlamps & tree
    ambCtx.save();
    ambCtx.globalCompositeOperation = 'lighter';
    for (const o of bokehOrbs) {
      const pulse = 0.5 + 0.5 * Math.sin(t * o.speed + o.phase);
      const r = o.r * (0.9 + pulse * 0.24) * (width / 375);
      const x = o.nx * width;
      const y = o.ny * height;
      const a = 0.04 + pulse * 0.095;
      const grad = ambCtx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${o.hue}, ${a})`);
      grad.addColorStop(0.55, `rgba(${o.hue}, ${a * 0.38})`);
      grad.addColorStop(1, `rgba(${o.hue}, 0)`);
      ambCtx.fillStyle = grad;
      ambCtx.beginPath();
      ambCtx.arc(x, y, r, 0, Math.PI * 2);
      ambCtx.fill();
    }
    ambCtx.restore();

    // Drifting multi-depth snowflakes
    for (const f of snowflakes) {
      f.y += f.vy * dt;
      f.x += Math.sin(t * 0.85 + f.phase) * f.drift * dt;
      if (f.y > height + 6) {
        f.y = -6;
        f.x = Math.random() * width;
      }
      if (f.x < -8) f.x = width + 8;
      if (f.x > width + 8) f.x = -8;
      ambCtx.fillStyle = `rgba(255, 250, 242, ${f.alpha})`;
      ambCtx.beginPath();
      ambCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ambCtx.fill();
    }
  }

  /* -------------------------------------------------------------
   * Fog rendering & wiping
   * ----------------------------------------------------------- */
  function fillFullFog() {
    fogCtx.save();
    fogCtx.globalCompositeOperation = 'source-over';
    fogCtx.clearRect(0, 0, width, height);
    if (frostReady) {
      drawCover(fogCtx, frostImg, width, height, 0.9);
      // Slight extra milky veil so the frost reads rich and wipeable
      const veil = fogCtx.createRadialGradient(
        width * 0.5, height * 0.48, width * 0.08,
        width * 0.5, height * 0.5, height * 0.65
      );
      veil.addColorStop(0, 'rgba(220, 230, 242, 0.16)');
      veil.addColorStop(1, 'rgba(206, 220, 236, 0.28)');
      fogCtx.fillStyle = veil;
      fogCtx.fillRect(0, 0, width, height);
    } else {
      const fb = fogCtx.createLinearGradient(0, 0, 0, height);
      fb.addColorStop(0, 'rgba(182, 200, 222, 0.88)');
      fb.addColorStop(0.5, 'rgba(220, 230, 242, 0.84)');
      fb.addColorStop(1, 'rgba(176, 194, 214, 0.90)');
      fogCtx.fillStyle = fb;
      fogCtx.fillRect(0, 0, width, height);
    }
    fogCtx.restore();
    clearGrid.fill(0);
    clearedRatio = 0;
  }

  function wipeCircle(x, y, radius, alpha) {
    fogCtx.save();
    fogCtx.globalCompositeOperation = 'destination-out';
    const g = fogCtx.createRadialGradient(x, y, radius * 0.08, x, y, radius);
    g.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
    g.addColorStop(0.55, `rgba(0, 0, 0, ${alpha * 0.54})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    fogCtx.fillStyle = g;
    fogCtx.beginPath();
    fogCtx.arc(x, y, radius, 0, Math.PI * 2);
    fogCtx.fill();
    fogCtx.restore();
  }

  function spawnDropletNear(x, y, radius) {
    if (droplets.length >= MAX_DROPLETS) return;
    const angle = (Math.random() - 0.5) * Math.PI * 1.4 + Math.PI * 0.5;
    const dist = radius * (0.45 + Math.random() * 0.48);
    const dx = clamp(x + Math.cos(angle) * dist, 6, width - 6);
    const dy = clamp(y + Math.sin(angle) * dist, 6, height - 10);
    const r = 1.8 + Math.random() * 3.1;
    droplets.push({
      x: dx,
      y: dy,
      r,
      vy: 0,
      maxVy: 0.95 + r * 0.46 + Math.random() * 0.55,
      stickTime: 0.12 + Math.random() * 0.65,
      released: false,
      wobble: Math.random() * Math.PI * 2,
      life: 1,
      alpha: 0.72 + Math.random() * 0.24
    });
  }

  function updateDroplets(dt) {
    dropCtx.clearRect(0, 0, width, height);
    if (!droplets.length) return;

    for (let i = droplets.length - 1; i >= 0; i--) {
      const d = droplets[i];
      if (d.stickTime > 0) {
        d.stickTime -= dt;
      } else {
        if (!d.released) {
          d.released = true;
          if (d.r > 4.2 && Math.random() < 0.28) sound.playDropPlink();
        }
        d.vy = Math.min(d.maxVy, d.vy + 2.2 * dt);
        d.wobble += dt * (4.5 + d.r);
        d.y += d.vy * (dt * 60) * 0.65;
        d.x += Math.sin(d.wobble) * 0.2;

        // Carve a delicate glistening clear trail onto the fog
        if (cardState !== 'revealed' || d.r > 2.2) {
          wipeCircle(d.x, d.y, Math.max(2.2, d.r * 0.95), 0.26);
        }
      }

      if (d.y > height + 12 || d.life <= 0) {
        droplets.splice(i, 1);
        continue;
      }
      if (d.y > height * 0.88) d.life -= dt * 1.4;

      // Draw glossy water bead with warm refraction & crisp specular highlight
      const a = clamp(d.alpha * d.life, 0, 1);
      const r = d.r;

      // Soft dark lower edge shadow
      dropCtx.fillStyle = `rgba(10, 18, 30, ${a * 0.42})`;
      dropCtx.beginPath();
      dropCtx.arc(d.x, d.y + 0.9, r * 1.04, 0, Math.PI * 2);
      dropCtx.fill();

      // Translucent bead body
      const bodyGrad = dropCtx.createRadialGradient(
        d.x - r * 0.3, d.y - r * 0.32, r * 0.1,
        d.x, d.y, r
      );
      bodyGrad.addColorStop(0, `rgba(255, 252, 245, ${a * 0.55})`);
      bodyGrad.addColorStop(0.55, `rgba(210, 224, 240, ${a * 0.22})`);
      bodyGrad.addColorStop(1, `rgba(246, 198, 120, ${a * 0.48})`);
      dropCtx.fillStyle = bodyGrad;
      dropCtx.beginPath();
      dropCtx.arc(d.x, d.y, r, 0, Math.PI * 2);
      dropCtx.fill();

      // Crisp specular pinpoint
      dropCtx.fillStyle = `rgba(255, 255, 255, ${a * 0.92})`;
      dropCtx.beginPath();
      dropCtx.arc(d.x - r * 0.32, d.y - r * 0.34, Math.max(0.65, r * 0.28), 0, Math.PI * 2);
      dropCtx.fill();
    }
  }

  /* -------------------------------------------------------------
   * State transitions: Reveal / Refog (Breath) / Clear All
   * ----------------------------------------------------------- */
  function setStageState(next) {
    cardState = next;
    stage.classList.remove('state-frosted', 'state-revealed', 'state-refogged');
    stage.classList.add(`state-${next}`);
  }

  function revealCard(silent = false) {
    if (cardState === 'revealed') return;
    setStageState('revealed');
    wipeHint.classList.add('is-hidden');
    progressPill.classList.remove('is-visible');
    if (!silent) sound.playRevealChime();
  }

  function triggerBreathRefog() {
    if (refogAnim) cancelAnimationFrame(refogAnim);
    if (clearAnim) {
      cancelAnimationFrame(clearAnim);
      clearAnim = null;
    }

    droplets = [];
    clearGrid.fill(0);
    clearedRatio = 0;

    setStageState('refogged');
    wipeHint.classList.add('is-hidden');
    progressPill.classList.remove('is-visible');

    // Trigger CSS puff animation cleanly
    breathBloom.classList.remove('is-breathing');
    void breathBloom.offsetWidth;
    breathBloom.classList.add('is-breathing');

    sound.playBreathWhoosh();
    showToast('哈了一口气 · 试试在雾面上画颗心吧', 2700);

    const start = performance.now();
    const duration = 1550;
    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const offCtx = offscreen.getContext('2d');

    if (frostReady) {
      drawCover(offCtx, frostImg, width, height, 0.9);
      const veil = offCtx.createRadialGradient(
        width * 0.5, height * 0.48, width * 0.08,
        width * 0.5, height * 0.5, height * 0.65
      );
      veil.addColorStop(0, 'rgba(220, 230, 242, 0.16)');
      veil.addColorStop(1, 'rgba(206, 220, 236, 0.28)');
      offCtx.fillStyle = veil;
      offCtx.fillRect(0, 0, width, height);
    } else {
      offCtx.fillStyle = 'rgba(216, 228, 240, 0.88)';
      offCtx.fillRect(0, 0, width, height);
    }

    // Save current fog state so we blend organically on top
    const prevSnap = document.createElement('canvas');
    prevSnap.width = fogCanvas.width;
    prevSnap.height = fogCanvas.height;
    prevSnap.getContext('2d').drawImage(fogCanvas, 0, 0);

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    const mCtx = maskCanvas.getContext('2d');

    const step = (now) => {
      const p = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - p, 2.2);

      // Draw previous wiped glass
      fogCtx.save();
      fogCtx.setTransform(1, 0, 0, 1, 0, 0);
      fogCtx.clearRect(0, 0, fogCanvas.width, fogCanvas.height);
      fogCtx.drawImage(prevSnap, 0, 0);
      fogCtx.restore();

      // Build soft expanding breath mask from lower-center upward
      mCtx.clearRect(0, 0, width, height);
      mCtx.globalCompositeOperation = 'source-over';
      mCtx.drawImage(offscreen, 0, 0);
      mCtx.globalCompositeOperation = 'destination-in';

      const radius = eased * Math.hypot(width, height) * 1.15;
      const g = mCtx.createRadialGradient(
        width * 0.5, height * 0.62, radius * 0.15,
        width * 0.5, height * 0.52, Math.max(10, radius)
      );
      g.addColorStop(0, `rgba(0,0,0,${Math.min(1, p * 1.4)})`);
      g.addColorStop(0.68, `rgba(0,0,0,${Math.min(1, p * 1.15)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      mCtx.fillStyle = g;
      mCtx.fillRect(0, 0, width, height);

      fogCtx.save();
      fogCtx.globalCompositeOperation = 'source-over';
      fogCtx.drawImage(maskCanvas, 0, 0, width, height);
      fogCtx.restore();

      if (p < 1) {
        refogAnim = requestAnimationFrame(step);
      } else {
        refogAnim = null;
        fillFullFog();
      }
    };
    refogAnim = requestAnimationFrame(step);
  }

  function triggerClearAll() {
    if (refogAnim) {
      cancelAnimationFrame(refogAnim);
      refogAnim = null;
    }
    if (clearAnim) cancelAnimationFrame(clearAnim);

    const start = performance.now();
    const duration = 780;
    const step = (now) => {
      const p = clamp((now - start) / duration, 0, 1);
      fogCtx.save();
      fogCtx.globalCompositeOperation = 'destination-out';
      fogCtx.fillStyle = `rgba(0, 0, 0, ${0.14 + p * 0.24})`;
      fogCtx.fillRect(0, 0, width, height);
      fogCtx.restore();

      if (p < 1) {
        clearAnim = requestAnimationFrame(step);
      } else {
        clearAnim = null;
        fogCtx.clearRect(0, 0, width, height);
        clearGrid.fill(1);
        clearedRatio = 1;
      }
    };
    clearAnim = requestAnimationFrame(step);
    hasStartedWiping = true;
    revealCard(false);
    showToast('整扇窗都擦亮了');
  }

  /* -------------------------------------------------------------
   * Pointer interaction (mouse + touch unified)
   * ----------------------------------------------------------- */
  function getStagePoint(ev) {
    const rect = fogCanvas.getBoundingClientRect();
    return {
      x: clamp(ev.clientX - rect.left, 0, width),
      y: clamp(ev.clientY - rect.top, 0, height)
    };
  }

  function strokeTo(pt) {
    if (refogAnim) {
      cancelAnimationFrame(refogAnim);
      refogAnim = null;
    }
    if (clearAnim) {
      cancelAnimationFrame(clearAnim);
      clearAnim = null;
    }

    const now = performance.now();
    const dtMs = Math.max(8, now - lastMoveTime);
    lastMoveTime = now;

    if (!lastPt) lastPt = pt;
    const dx = pt.x - lastPt.x;
    const dy = pt.y - lastPt.y;
    const dist = Math.hypot(dx, dy);
    const speed = dist / dtMs; // px/ms

    const baseR = clamp(width * 0.092, 26, 44);
    const radius = clamp(baseR * (1.06 - speed * 0.14), baseR * 0.72, baseR * 1.16);
    const steps = Math.max(1, Math.ceil(dist / 5));

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = lastPt.x + dx * t;
      const sy = lastPt.y + dy * t;
      wipeCircle(sx, sy, radius, 0.56);
      stampCoverageGrid(sx, sy, radius * 0.86, 0.52);

      // Spawn physical water beads along the wiping rim
      if (Math.random() < 0.14) {
        spawnDropletNear(sx, sy, radius);
      }
    }

    lastPt = pt;
    sound.setWipeLevel(0.35 + clamp(speed * 0.65, 0, 0.65));

    if (!hasStartedWiping) {
      hasStartedWiping = true;
      wipeHint.classList.add('is-hidden');
    }

    const ratio = recalcClearedRatio();

    if (cardState === 'frosted') {
      if (ratio >= 0.02 && ratio < REVEAL_THRESHOLD) {
        progressNum.textContent = `${Math.round(ratio * 100)}%`;
        progressPill.classList.add('is-visible');
      }
      if (ratio >= REVEAL_THRESHOLD) {
        revealCard(false);
      }
    } else if (cardState === 'refogged' && ratio >= REFOG_REWIPE_THRESHOLD) {
      revealCard(false);
    }
  }

  fogCanvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    isPointerDown = true;
    fogCanvas.setPointerCapture(ev.pointerId);
    lastMoveTime = performance.now();
    lastPt = getStagePoint(ev);
    strokeTo(lastPt);
  });

  fogCanvas.addEventListener('pointermove', (ev) => {
    if (!isPointerDown) return;
    strokeTo(getStagePoint(ev));
  });

  function endPointer(ev) {
    if (!isPointerDown) return;
    isPointerDown = false;
    lastPt = null;
    sound.setWipeLevel(0);
    if (ev && ev.pointerId !== undefined && fogCanvas.hasPointerCapture(ev.pointerId)) {
      fogCanvas.releasePointerCapture(ev.pointerId);
    }
  }

  fogCanvas.addEventListener('pointerup', endPointer);
  fogCanvas.addEventListener('pointercancel', endPointer);

  /* -------------------------------------------------------------
   * Postcard Export (756x1344 composite PNG)
   * ----------------------------------------------------------- */
  function wrapTextLines(ctx, text, maxWidth) {
    const noStart = '。，！？；：、」』）》.,!?;:';
    const out = [];
    const paragraphs = text.split(/\n/);
    for (const para of paragraphs) {
      let line = '';
      for (const ch of para) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line.length > 0 && !noStart.includes(ch)) {
          out.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }

  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(parts[1]);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function exportPostcard() {
    if (!sceneImg.complete || !sceneImg.naturalWidth) {
      showToast('图片正在加载，请稍候再试');
      return;
    }

    const ew = 756;
    const eh = 1344;
    const out = document.createElement('canvas');
    out.width = ew;
    out.height = eh;
    const ctx = out.getContext('2d');

    try {
      // 1. Exterior winter scene (match slight dream blur if refogged)
      ctx.save();
      if (cardState !== 'revealed') {
        ctx.filter = cardState === 'refogged' ? 'blur(10px) brightness(0.88)' : 'blur(12px) brightness(0.85)';
      }
      drawCover(ctx, sceneImg, ew, eh, 1);
      ctx.restore();

      // Vignette
      const vig = ctx.createLinearGradient(0, 0, 0, eh);
      vig.addColorStop(0, 'rgba(10, 16, 28, 0.42)');
      vig.addColorStop(0.24, 'rgba(10, 16, 28, 0.06)');
      vig.addColorStop(0.56, 'rgba(10, 16, 28, 0.0)');
      vig.addColorStop(0.82, 'rgba(9, 13, 22, 0.65)');
      vig.addColorStop(1, 'rgba(8, 12, 20, 0.88)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, ew, eh);

      // 2. Ambient snow & bokeh
      ctx.drawImage(ambientCanvas, 0, 0, ew, eh);

      // 3. Current fog mask (preserves user's hand-drawn wipes / hearts!)
      ctx.drawImage(fogCanvas, 0, 0, ew, eh);

      // 4. Water droplets
      ctx.drawImage(dropletCanvas, 0, 0, ew, eh);

      // 4b. Soft legibility scrim above frost so top eyebrow & bottom greeting stay crisp
      const textScrim = ctx.createLinearGradient(0, 0, 0, eh);
      textScrim.addColorStop(0, 'rgba(8, 13, 24, 0.42)');
      textScrim.addColorStop(0.14, 'rgba(8, 13, 24, 0)');
      textScrim.addColorStop(0.66, 'rgba(8, 13, 24, 0)');
      textScrim.addColorStop(1, 'rgba(8, 13, 24, 0.56)');
      ctx.fillStyle = textScrim;
      ctx.fillRect(0, 0, ew, eh);

      // 5. Typography
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Top eyebrow positioned cleanly inside upper midnight-blue sky
      ctx.font = '600 22px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(255, 244, 222, 0.92)';
      ctx.shadowColor = 'rgba(6, 10, 18, 0.88)';
      ctx.shadowBlur = 14;
      ctx.fillText('MERRY CHRISTMAS  ·  2026', ew / 2, 106);

      if (cardState === 'refogged') {
        // Secret breath-etched message centered
        ctx.font = '44px "Ma Shan Zheng", "Kaiti SC", "KaiTi", "Noto Serif SC", serif';
        ctx.fillStyle = 'rgba(255, 250, 242, 0.96)';
        ctx.shadowColor = 'rgba(220, 230, 242, 0.8)';
        ctx.shadowBlur = 22;
        const lines = wrapTextLines(ctx, copyData.secret, ew * 0.8);
        const startY = eh * 0.44 - ((lines.length - 1) * 60) / 2;
        lines.forEach((l, i) => ctx.fillText(l, ew / 2, startY + i * 60));

        ctx.font = '24px "Noto Serif SC", "Songti SC", serif';
        ctx.fillStyle = 'rgba(255, 244, 222, 0.78)';
        ctx.shadowBlur = 10;
        ctx.fillText(copyData.from, ew / 2, eh - 96);
      } else {
        // Dynamic bottom-anchored layout so multi-line presets NEVER clip or orphan punctuation
        ctx.font = '30px "Ma Shan Zheng", "Kaiti SC", "KaiTi", "Noto Serif SC", serif';
        const lines = wrapTextLines(ctx, copyData.msg, ew * 0.9);
        const lineH = 46;
        const sigY = eh - 64;
        const bodyBottomY = sigY - 56;
        const firstLineY = bodyBottomY - (lines.length - 1) * lineH;
        const toY = firstLineY - 54;
        const heartCenterY = toY - 60;

        // Draw crimson heart icon + golden spark above recipient
        ctx.save();
        ctx.translate(ew / 2 - 34, heartCenterY - 29);
        ctx.scale(1.22, 1.22);
        const p = new Path2D(
          'M28 42.5C27.1 41.8 6.5 27.6 6.5 15.2C6.5 9.2 11.1 4.5 16.9 4.5C21.1 4.5 24.8 7 28 11C31.2 7 34.9 4.5 39.1 4.5C44.9 4.5 49.5 9.2 49.5 15.2C49.5 27.6 28.9 41.8 28 42.5Z'
        );
        ctx.strokeStyle = '#E25B55';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(226, 91, 85, 0.6)';
        ctx.shadowBlur = 12;
        ctx.stroke(p);
        const spark = new Path2D('M44 6.5L45.3 9.7L48.5 11L45.3 12.3L44 15.5L42.7 12.3L39.5 11L42.7 9.7Z');
        ctx.fillStyle = '#F6B95E';
        ctx.shadowColor = 'rgba(246, 185, 94, 0.7)';
        ctx.fill(spark);
        ctx.restore();

        ctx.font = '36px "Ma Shan Zheng", "Kaiti SC", "KaiTi", "Noto Serif SC", serif';
        ctx.fillStyle = 'rgba(246, 185, 94, 0.98)';
        ctx.shadowColor = 'rgba(6, 10, 18, 0.94)';
        ctx.shadowBlur = 16;
        ctx.fillText(copyData.to, ew / 2, toY);

        ctx.font = '30px "Ma Shan Zheng", "Kaiti SC", "KaiTi", "Noto Serif SC", serif';
        ctx.fillStyle = '#FFF8EC';
        lines.forEach((l, i) => {
          ctx.fillText(l, ew / 2, firstLineY + i * lineH);
        });

        ctx.font = '23px "Noto Serif SC", "Songti SC", serif';
        ctx.fillStyle = 'rgba(255, 244, 222, 0.9)';
        ctx.fillText(copyData.from, ew / 2, sigY);
      }

      const dataUrl = out.toDataURL('image/png');
      exportPreview.src = dataUrl;

      if (lastDownloadUrl) {
        URL.revokeObjectURL(lastDownloadUrl);
        lastDownloadUrl = null;
      }
      try {
        const blob = dataUrlToBlob(dataUrl);
        lastDownloadUrl = URL.createObjectURL(blob);
        btnDownloadImg.href = lastDownloadUrl;
      } catch (_) {
        btnDownloadImg.href = dataUrl;
      }

      exportModal.hidden = false;
    } catch (err) {
      console.error('[exportPostcard] failed:', err);
      showToast('明信片生成失败，请刷新页面或使用截图保存', 3200);
    }
  }

  /* -------------------------------------------------------------
   * Customizer drawer
   * ----------------------------------------------------------- */
  function openDrawer() {
    inputTo.value = copyData.to;
    inputMsg.value = copyData.msg;
    inputSecret.value = copyData.secret;
    inputFrom.value = copyData.from;
    customBackdrop.hidden = false;
    customDrawer.classList.add('is-open');
    customDrawer.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    customDrawer.classList.remove('is-open');
    customDrawer.setAttribute('aria-hidden', 'true');
    customBackdrop.hidden = true;
  }

  presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const key = chip.getAttribute('data-preset');
      const preset = PRESETS[key];
      if (!preset) return;
      presetChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      inputTo.value = preset.to;
      inputMsg.value = preset.msg;
      inputSecret.value = preset.secret;
      inputFrom.value = preset.from;
    });
  });

  customForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    applyCopy({
      to: inputTo.value,
      msg: inputMsg.value,
      secret: inputSecret.value,
      from: inputFrom.value
    });
    closeDrawer();
    showToast('已更新车窗祝福语');
  });

  btnCopyLink.addEventListener('click', async () => {
    const params = new URLSearchParams({
      to: inputTo.value.trim() || PRESETS.lover.to,
      msg: inputMsg.value.trim() || PRESETS.lover.msg,
      secret: inputSecret.value.trim() || PRESETS.lover.secret,
      from: inputFrom.value.trim() || PRESETS.lover.from
    });
    const baseUrl = window.location.href.split('#')[0].split('?')[0];
    const url = `${baseUrl}?${params.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('已复制专属祝福链接');
    } catch (_) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? '已复制专属祝福链接' : '复制失败，请手动复制地址栏链接');
      } catch (__) {
        showToast('复制失败，请手动复制地址栏链接');
      }
    }
  });

  /* -------------------------------------------------------------
   * Wire up buttons & resize
   * ----------------------------------------------------------- */
  btnAudio.addEventListener('click', () => sound.toggle());
  btnCustomize.addEventListener('click', openDrawer);
  btnCloseDrawer.addEventListener('click', closeDrawer);
  customBackdrop.addEventListener('click', closeDrawer);

  btnBreath.addEventListener('click', triggerBreathRefog);
  btnClear.addEventListener('click', triggerClearAll);
  btnSave.addEventListener('click', exportPostcard);

  btnCloseExport.addEventListener('click', () => {
    exportModal.hidden = true;
  });
  exportModal.addEventListener('click', (ev) => {
    if (ev.target === exportModal) exportModal.hidden = true;
  });

  function resizeCanvases(preserveFog) {
    const rect = stage.getBoundingClientRect();
    const newW = Math.max(240, Math.round(rect.width));
    const newH = Math.max(360, Math.round(rect.height));
    const newDpr = Math.min(window.devicePixelRatio || 1, 2);

    let snap = null;
    if (preserveFog && fogCanvas.width > 0 && fogCanvas.height > 0) {
      snap = document.createElement('canvas');
      snap.width = fogCanvas.width;
      snap.height = fogCanvas.height;
      snap.getContext('2d').drawImage(fogCanvas, 0, 0);
    }

    width = newW;
    height = newH;
    dpr = newDpr;

    [ambientCanvas, fogCanvas, dropletCanvas].forEach((c) => {
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      const cx = c.getContext('2d');
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    });

    computeActiveCells();
    initAmbient();

    if (snap) {
      fogCtx.drawImage(snap, 0, 0, width, height);
    } else if (cardState === 'revealed' && clearedRatio >= 0.99) {
      fogCtx.clearRect(0, 0, width, height);
    } else {
      fillFullFog();
    }
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => resizeCanvases(true), 120);
  });

  /* -------------------------------------------------------------
   * Animation loop & boot
   * ----------------------------------------------------------- */
  let lastFrame = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const t = now * 0.001;
    renderAmbient(dt, t);
    updateDroplets(dt);
    requestAnimationFrame(loop);
  }

  function boot() {
    loadCopyFromUrl();
    resizeCanvases(false);

    const embedded = window.__WINTER_ASSETS__;
    if (embedded && embedded.scene) {
      sceneImg.src = embedded.scene;
    }

    frostImg.onload = () => {
      frostReady = true;
      if (!hasStartedWiping && cardState === 'frosted') {
        fillFullFog();
      }
    };
    frostImg.onerror = () => {
      frostReady = false;
      fillFullFog();
    };
    frostImg.src = (embedded && embedded.frost) ? embedded.frost : './assets/frost_overlay.jpg';

    sound.tryAutoStart();
    requestAnimationFrame(loop);
  }

  boot();
})();
