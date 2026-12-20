'use strict';

(() => {
  // ---------- DOM ----------
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const hud = document.getElementById('hud');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySubtitle = document.getElementById('overlay-subtitle');
  const resultBox = document.getElementById('result-box');
  const statDealt = document.getElementById('stat-dealt');
  const statTime = document.getElementById('stat-time');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const p1PctEl = document.getElementById('p1-pct');
  const p2PctEl = document.getElementById('p2-pct');
  const p1StocksEl = document.getElementById('p1-stocks');
  const p2StocksEl = document.getElementById('p2-stocks');
  const diffBtns = Array.from(document.querySelectorAll('.diff-btn'));
  const dpad = document.getElementById('dpad');
  const btnLeft = document.getElementById('btn-left');
  const btnRight = document.getElementById('btn-right');
  const btnJump = document.getElementById('btn-jump');
  const btnAtk = document.getElementById('btn-atk');
  const btnSmash = document.getElementById('btn-smash');
  const btnUpB = document.getElementById('btn-upb');

  // ---------- Audio (Web Audio API) ----------
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function tone(freq, endFreq, dur, type = 'triangle', gainPeak = 0.14) {
    if (muted || !audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function sfxJump(isDouble) {
    tone(isDouble ? 360 : 250, isDouble ? 680 : 480, 0.11, 'sine', 0.09);
  }

  function sfxSwing(heavy) {
    tone(heavy ? 240 : 420, heavy ? 90 : 190, heavy ? 0.16 : 0.08, 'sawtooth', heavy ? 0.07 : 0.04);
  }

  function sfxHit(power) {
    const heavy = power > 14;
    tone(heavy ? 180 : 260, 48, heavy ? 0.22 : 0.11, heavy ? 'square' : 'triangle', heavy ? 0.18 : 0.12);
    if (heavy) tone(520, 120, 0.14, 'sawtooth', 0.09);
  }

  function sfxUpB() {
    tone(220, 740, 0.22, 'sawtooth', 0.1);
  }

  function sfxKO() {
    tone(150, 34, 0.52, 'sawtooth', 0.22);
    tone(420, 70, 0.38, 'square', 0.1);
  }

  function sfxWin(won) {
    const notes = won ? [392, 523, 659, 784] : [330, 294, 247, 196];
    notes.forEach((f, i) => {
      setTimeout(() => tone(f, f, 0.18, 'triangle', 0.12), i * 110);
    });
  }

  // ---------- Stage & World ----------
  const BLAST = { left: -660, right: 660, top: -480, bottom: 390 };
  const PLATFORMS = [
    { x: -300, y: 80, w: 600, h: 40, solid: true },
    { x: -250, y: -40, w: 150, h: 14, solid: false },
    { x: 100, y: -40, w: 150, h: 14, solid: false },
    { x: -80, y: -150, w: 160, h: 14, solid: false },
  ];

  const GRAVITY = 1520;
  const MAX_STOCKS = 3;

  const MOVES = {
    atk: {
      name: 'atk',
      windup: 0.06,
      active: 0.11,
      recovery: 0.14,
      dmg: 9,
      baseKb: 250,
      scaleKb: 4.5,
      angleDeg: 32,
      rangeX: 64,
      rangeY: 36,
      offsetY: -2,
      lunge: 150,
      hitstop: 0.045,
      color: '#ffd166',
    },
    smash: {
      name: 'smash',
      windup: 0.17,
      active: 0.13,
      recovery: 0.24,
      dmg: 19,
      baseKb: 390,
      scaleKb: 8.1,
      angleDeg: 34,
      rangeX: 84,
      rangeY: 46,
      offsetY: -4,
      lunge: 330,
      hitstop: 0.088,
      color: '#ff5c8a',
    },
    upb: {
      name: 'upb',
      windup: 0.03,
      active: 0.22,
      recovery: 0.2,
      dmg: 12,
      baseKb: 310,
      scaleKb: 5.5,
      angleDeg: 74,
      rangeX: 52,
      rangeY: 62,
      offsetY: -18,
      lunge: 80,
      hitstop: 0.06,
      color: '#a855f7',
    },
  };

  // ---------- Background stars ----------
  const stars = Array.from({ length: 72 }, (_, i) => ({
    x: ((i * 197) % 1600) - 800,
    y: ((i * 113) % 1000) - 520,
    r: (i % 3) * 0.75 + 0.8,
    a: 0.25 + (i % 5) * 0.14,
  }));

  // ---------- Input ----------
  const input = { left: false, right: false };
  const keys = { left: false, right: false };
  const activeDirPointers = new Map();

  function refreshDirButtons() {
    btnLeft.classList.toggle('pressed', input.left);
    btnRight.classList.toggle('pressed', input.right);
  }

  function updateDpadFromPointers() {
    let l = keys.left;
    let r = keys.right;
    const mid = dpad.getBoundingClientRect().left + dpad.getBoundingClientRect().width / 2;
    for (const x of activeDirPointers.values()) {
      if (x < mid) l = true;
      else r = true;
    }
    input.left = l;
    input.right = r;
    refreshDirButtons();
  }

  dpad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ensureAudio();
    dpad.setPointerCapture(e.pointerId);
    activeDirPointers.set(e.pointerId, e.clientX);
    updateDpadFromPointers();
  });
  dpad.addEventListener('pointermove', (e) => {
    if (!activeDirPointers.has(e.pointerId)) return;
    activeDirPointers.set(e.pointerId, e.clientX);
    updateDpadFromPointers();
  });
  const endDpad = (e) => {
    if (!activeDirPointers.has(e.pointerId)) return;
    activeDirPointers.delete(e.pointerId);
    updateDpadFromPointers();
  };
  dpad.addEventListener('pointerup', endDpad);
  dpad.addEventListener('pointercancel', endDpad);

  function bindActionBtn(btn, fn) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureAudio();
      btn.classList.add('pressed');
      if (state === 'playing') fn();
    });
    const rel = () => btn.classList.remove('pressed');
    btn.addEventListener('pointerup', rel);
    btn.addEventListener('pointercancel', rel);
    btn.addEventListener('pointerleave', rel);
  }

  bindActionBtn(btnJump, () => tryJump(p1));
  bindActionBtn(btnAtk, () => tryMove(p1, 'atk'));
  bindActionBtn(btnSmash, () => tryMove(p1, 'smash'));
  bindActionBtn(btnUpB, () => tryMove(p1, 'upb'));

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'a' || k === 'arrowleft') { keys.left = true; updateDpadFromPointers(); }
    if (k === 'd' || k === 'arrowright') { keys.right = true; updateDpadFromPointers(); }
    if (state !== 'playing') return;
    if (k === 'w' || k === 'arrowup' || k === ' ') { e.preventDefault(); tryJump(p1); }
    if (k === 'j' || k === 'z') tryMove(p1, 'atk');
    if (k === 'k' || k === 'x') tryMove(p1, 'smash');
    if (k === 'l' || k === 'c') tryMove(p1, 'upb');
  });

  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'a' || k === 'arrowleft') { keys.left = false; updateDpadFromPointers(); }
    if (k === 'd' || k === 'arrowright') { keys.right = false; updateDpadFromPointers(); }
  });

  // ---------- Capitán Perú Sprite Sheet ----------
  const capImg = new Image();
  let capReady = false;
  capImg.onload = () => { capReady = true; };
  capImg.src = 'capitanperu.png';

  const CAP_SCALE = 0.68;
  // [sx, sy, sw, sh, anchorX]
  const CAP_FRAMES = {
    idle0: [4, 4, 59, 96, 0.52],
    idle1: [67, 4, 57, 97, 0.52],
    idle2: [128, 4, 59, 97, 0.52],
    idle3: [191, 4, 58, 96, 0.52],
    run0: [253, 4, 73, 88, 0.5],
    run1: [330, 4, 72, 88, 0.5],
    run2: [406, 4, 76, 84, 0.5],
    run3: [486, 4, 77, 87, 0.5],
    run4: [567, 4, 72, 88, 0.5],
    run5: [643, 4, 76, 88, 0.5],
    run6: [723, 4, 77, 84, 0.5],
    jump0: [804, 4, 61, 97, 0.52],
    jump1: [869, 4, 66, 96, 0.52],
    fall: [939, 4, 81, 95, 0.5],
    atk0: [4, 105, 79, 88, 0.42],
    atk1: [87, 105, 79, 87, 0.36],
    atk2: [170, 105, 82, 87, 0.42],
    atk3: [256, 105, 85, 89, 0.42],
    smash0: [345, 105, 74, 86, 0.44],
    smash1: [423, 105, 81, 86, 0.44],
    smash2: [508, 105, 89, 86, 0.4],
    smash3: [601, 105, 93, 80, 0.36],
    smash4: [698, 105, 102, 91, 0.34],
    smash5: [804, 105, 95, 101, 0.36],
    upb0: [903, 105, 54, 105, 0.5],
    upb1: [4, 214, 81, 109, 0.52],
    shield: [89, 214, 67, 28, 0.5],
    hurt0: [160, 214, 75, 89, 0.5],
    hurt1: [239, 214, 81, 73, 0.5],
    tumble: [324, 214, 85, 60, 0.5],
  };

  function pickCapFrame(f) {
    if (f.hitstun > 0) {
      return Math.hypot(f.vx, f.vy) > 420 ? 'tumble' : (f.hitstun > 0.25 ? 'hurt1' : 'hurt0');
    }
    if (f.move) {
      const m = f.move;
      const t = f.moveTime;
      const total = m.windup + m.active + m.recovery;
      const p = Math.min(0.999, t / total);
      if (m.name === 'atk') {
        if (!f.onGround) return 'atk3';
        if (t < m.windup) return 'atk0';
        if (t < m.windup + m.active) return 'atk1';
        return 'atk2';
      }
      if (m.name === 'smash') {
        const idx = Math.min(5, Math.floor(p * 6));
        return `smash${idx}`;
      }
      if (m.name === 'upb') {
        return t < m.windup + 0.04 ? 'upb0' : 'upb1';
      }
    }
    if (!f.onGround) {
      if (f.vy > 70) return 'fall';
      return f.jumpsLeft === 0 ? 'jump1' : 'jump0';
    }
    if (Math.abs(f.vx) > 28) {
      const speed = Math.max(8, Math.abs(f.vx) * 0.045);
      return `run${Math.floor(f.animT * speed) % 7}`;
    }
    return `idle${Math.floor(f.animT * 5) % 4}`;
  }

  // ---------- Game State ----------
  let state = 'menu'; // 'menu' | 'playing' | 'ended'
  let difficulty = 'easy';
  let p1 = null;
  let p2 = null;
  let hitstop = 0;
  let shake = 0;
  let matchTime = 0;
  let dmgDealt = 0;
  let particles = [];
  let blasts = [];
  let floaters = [];
  let cam = { x: 0, y: -15, zoom: 1 };
  let aiTimer = 0;
  let aiDir = 0;
  let lastFrame = performance.now();
  let viewW = 1;
  let viewH = 1;

  function makeFighter(id, x, color, accent, facing) {
    return {
      id,
      x,
      y: 20,
      vx: 0,
      vy: 0,
      w: 36,
      h: 52,
      facing,
      color,
      accent,
      onGround: false,
      jumpsLeft: 2,
      upBReady: true,
      pct: 0,
      stocks: MAX_STOCKS,
      hitstun: 0,
      invuln: 0,
      move: null,
      moveTime: 0,
      moveHit: false,
      flash: 0,
      squash: 1,
      smokeTimer: 0,
      animT: 0,
    };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function startMatch() {
    ensureAudio();
    p1 = makeFighter('p1', -150, '#5ce1e6', '#ffd166', 1);
    p2 = makeFighter('p2', 150, '#ff5c8a', '#c084fc', -1);
    particles = [];
    blasts = [];
    floaters = [];
    hitstop = 0;
    shake = 0;
    matchTime = 0;
    dmgDealt = 0;
    aiTimer = 0;
    aiDir = 0;
    cam = { x: 0, y: -20, zoom: 1 };
    state = 'playing';
    hud.classList.remove('hidden');
    overlay.classList.add('hidden');
    syncHUD();
  }

  function pctColor(pct) {
    if (pct < 45) return '#f4f6ff';
    if (pct < 90) return '#ffd166';
    if (pct < 140) return '#ff8c42';
    return '#ff4d6d';
  }

  function syncHUD() {
    p1PctEl.textContent = `${Math.round(p1.pct)}%`;
    p2PctEl.textContent = `${Math.round(p2.pct)}%`;
    p1PctEl.style.color = pctColor(p1.pct);
    p2PctEl.style.color = pctColor(p2.pct);
    p1StocksEl.textContent = '●'.repeat(p1.stocks) + '○'.repeat(Math.max(0, MAX_STOCKS - p1.stocks));
    p2StocksEl.textContent = '●'.repeat(p2.stocks) + '○'.repeat(Math.max(0, MAX_STOCKS - p2.stocks));
  }

  function spawnParticles(x, y, color, count, speed = 260, size = 4) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 0.22 + Math.random() * 0.28,
        maxLife: 0.5,
        color,
        r: size * (0.6 + Math.random() * 0.8),
      });
    }
  }

  function tryJump(f) {
    if (f.hitstun > 0) return;
    if (f.move && f.move.name === 'upb') return;
    if (f.onGround) {
      f.vy = -590;
      f.onGround = false;
      f.jumpsLeft = 1;
      f.squash = 1.24;
      sfxJump(false);
      spawnParticles(f.x, f.y + f.h / 2, '#d6e2ff', 5, 110, 3);
    } else if (f.jumpsLeft > 0) {
      f.vy = -555;
      f.jumpsLeft -= 1;
      f.squash = 1.2;
      sfxJump(true);
      spawnParticles(f.x, f.y + f.h / 2, f.color, 7, 130, 3);
    }
  }

  function tryMove(f, moveName) {
    if (f.hitstun > 0 || f.move) return;
    if (moveName === 'upb' && !f.upBReady) return;
    const def = MOVES[moveName];
    f.move = def;
    f.moveTime = 0;
    f.moveHit = false;
    if (moveName === 'upb') {
      f.upBReady = false;
      f.onGround = false;
      f.vy = -670;
      f.vx = f.facing * 230;
      f.squash = 1.32;
      sfxUpB();
      spawnParticles(f.x, f.y + 10, '#c084fc', 12, 220, 4);
    } else {
      f.vx += f.facing * def.lunge;
      sfxSwing(moveName === 'smash');
    }
  }

  function applyHit(att, def, move) {
    def.pct += move.dmg;
    if (att.id === 'p1') dmgDealt += move.dmg;

    const kb = move.baseKb + def.pct * move.scaleKb;
    const ang = (move.angleDeg * Math.PI) / 180;
    def.vx = Math.cos(ang) * kb * att.facing;
    def.vy = -Math.sin(ang) * kb;
    def.onGround = false;
    def.hitstun = Math.min(0.85, 0.14 + kb * 0.00058);
    def.move = null;
    def.flash = 0.18;
    def.squash = 0.72;
    def.upBReady = true;

    hitstop = move.hitstop;
    shake = Math.min(20, 5 + kb * 0.018);
    sfxHit(move.dmg);

    const hx = (att.x + def.x) / 2;
    const hy = (att.y + def.y) / 2;
    spawnParticles(hx, hy, move.color, move.name === 'smash' ? 18 : 10, kb * 0.55, move.name === 'smash' ? 6 : 4);
    floaters.push({ x: def.x, y: def.y - 36, text: `+${move.dmg}%`, color: move.color, life: 0.65 });
    syncHUD();
  }

  function checkHitbox(att, def) {
    if (!att.move || att.moveHit || def.invuln > 0) return;
    const m = att.move;
    if (att.moveTime < m.windup || att.moveTime > m.windup + m.active) return;

    const cx = att.x + att.facing * (m.rangeX * 0.52);
    const cy = att.y + m.offsetY;
    const hitX = Math.abs(def.x - cx) < m.rangeX * 0.55 + def.w * 0.5;
    const hitY = Math.abs(def.y - cy) < m.rangeY * 0.55 + def.h * 0.5;
    if (hitX && hitY) {
      att.moveHit = true;
      applyHit(att, def, m);
    }
  }

  function handleKO(f) {
    f.stocks -= 1;
    sfxKO();
    shake = 22;
    hitstop = 0.08;

    const ang = Math.atan2(-f.y, -f.x);
    blasts.push({
      x: Math.max(BLAST.left + 80, Math.min(BLAST.right - 80, f.x)),
      y: Math.max(BLAST.top + 80, Math.min(BLAST.bottom - 80, f.y)),
      angle: ang,
      color: f.color,
      life: 0.5,
      maxLife: 0.5,
    });
    spawnParticles(
      Math.max(-420, Math.min(420, f.x)),
      Math.max(-280, Math.min(240, f.y)),
      f.color,
      26,
      460,
      7
    );

    syncHUD();

    if (f.stocks <= 0) {
      endMatch(p1.stocks > 0);
      return;
    }

    f.x = f.id === 'p1' ? -110 : 110;
    f.y = -190;
    f.vx = 0;
    f.vy = 0;
    f.pct = 0;
    f.hitstun = 0;
    f.move = null;
    f.invuln = 1.6;
    f.jumpsLeft = 2;
    f.upBReady = true;
    syncHUD();
  }

  function endMatch(playerWon) {
    state = 'ended';
    sfxWin(playerWon);
    hud.classList.add('hidden');
    overlay.classList.remove('hidden');
    resultBox.classList.remove('hidden');
    overlayTitle.innerHTML = playerWon ? '¡<span>Victoria</span>!' : '<span>Derrota</span>';
    overlaySubtitle.textContent = playerWon
      ? 'Has sacado al rival del escenario.'
      : 'El rival te ha hecho KO. ¡Revancha!';
    statDealt.textContent = `${Math.round(dmgDealt)}%`;
    statTime.textContent = `${Math.round(matchTime)}s`;
    startBtn.textContent = 'REVANCHA';
  }

  function updateFighter(f, dt, moveDir) {
    f.animT += dt;
    f.squash += (1 - f.squash) * Math.min(1, dt * 12);
    if (f.invuln > 0) f.invuln = Math.max(0, f.invuln - dt);
    if (f.flash > 0) f.flash = Math.max(0, f.flash - dt);

    if (f.hitstun > 0) {
      f.hitstun = Math.max(0, f.hitstun - dt);
    } else if (f.move) {
      f.moveTime += dt;
      const total = f.move.windup + f.move.active + f.move.recovery;
      if (f.moveTime >= total) {
        f.move = null;
        f.moveTime = 0;
      }
    }

    // Horizontal control
    const canSteer = f.hitstun <= 0 && (!f.move || f.move.name === 'upb');
    const maxSpeed = f.onGround ? 340 : 300;
    if (canSteer && moveDir !== 0) {
      f.facing = moveDir > 0 ? 1 : -1;
      const accel = f.onGround ? 2400 : 1550;
      f.vx += moveDir * accel * dt;
      if (Math.abs(f.vx) > maxSpeed && Math.sign(f.vx) === moveDir) {
        f.vx += (moveDir * maxSpeed - f.vx) * Math.min(1, dt * 9);
      }
    } else if (f.hitstun <= 0) {
      const friction = f.onGround ? 1850 : 340;
      if (Math.abs(f.vx) <= friction * dt) f.vx = 0;
      else f.vx -= Math.sign(f.vx) * friction * dt;
    } else {
      // Gentle drag in hitstun
      f.vx *= Math.pow(0.65, dt);
    }

    // Gravity
    const gravScale = f.move && f.move.name === 'upb' && f.vy < 0 ? 0.85 : 1;
    f.vy = Math.min(920, f.vy + GRAVITY * gravScale * dt);

    const prevBottom = f.y + f.h / 2;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.onGround = false;

    // Platform collisions (top-landing, pass-through on thin platforms)
    const currBottom = f.y + f.h / 2;
    if (f.vy >= 0) {
      for (const plat of PLATFORMS) {
        const withinX = f.x + f.w * 0.4 > plat.x && f.x - f.w * 0.4 < plat.x + plat.w;
        if (withinX && prevBottom <= plat.y + 10 && currBottom >= plat.y) {
          f.y = plat.y - f.h / 2;
          if (f.vy > 260) f.squash = 0.8;
          f.vy = 0;
          f.onGround = true;
          f.jumpsLeft = 2;
          f.upBReady = true;
          break;
        }
      }
    }

    // Side bounce on main island wall
    const main = PLATFORMS[0];
    if (f.y + f.h * 0.4 > main.y + 8 && f.y - f.h * 0.4 < main.y + main.h) {
      if (f.x + f.w / 2 > main.x && f.x < main.x && f.vx > 0) {
        f.x = main.x - f.w / 2;
        f.vx *= -0.4;
      } else if (f.x - f.w / 2 < main.x + main.w && f.x > main.x + main.w && f.vx < 0) {
        f.x = main.x + main.w + f.w / 2;
        f.vx *= -0.4;
      }
    }

    // Launch smoke trail
    if (f.hitstun > 0 && Math.hypot(f.vx, f.vy) > 360) {
      f.smokeTimer -= dt;
      if (f.smokeTimer <= 0) {
        f.smokeTimer = 0.032;
        particles.push({
          x: f.x,
          y: f.y,
          vx: (Math.random() - 0.5) * 30,
          vy: (Math.random() - 0.5) * 30,
          life: 0.32,
          maxLife: 0.32,
          color: '#e2e8f0',
          r: 8 + Math.random() * 5,
        });
      }
    }

    // Blast zone KO check
    if (f.x < BLAST.left || f.x > BLAST.right || f.y < BLAST.top || f.y > BLAST.bottom) {
      handleKO(f);
    }
  }

  function updateAI(dt) {
    const react = difficulty === 'normal' ? 0.14 : 0.28;
    const smashChance = difficulty === 'normal' ? 0.42 : 0.22;

    aiTimer -= dt;
    const offStageLeft = p2.x < -280;
    const offStageRight = p2.x > 280;

    // Priority 1: recover to stage!
    if (offStageLeft || offStageRight) {
      aiDir = offStageLeft ? 1 : -1;
      if (p2.hitstun <= 0 && p2.y > 40 && p2.vy > 0) {
        if (p2.jumpsLeft > 0) tryJump(p2);
        else if (p2.upBReady) tryMove(p2, 'upb');
      }
      return;
    }

    if (aiTimer > 0) return;
    aiTimer = react * (0.7 + Math.random() * 0.6);

    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    const dist = Math.hypot(dx, dy);

    aiDir = Math.abs(dx) > 46 ? Math.sign(dx) : 0;

    if (p2.hitstun <= 0 && !p2.move) {
      if (dy < -75 && Math.abs(dx) < 220 && Math.random() < 0.65) {
        tryJump(p2);
      }
      if (dist < 88 && Math.abs(dy) < 62) {
        p2.facing = dx >= 0 ? 1 : -1;
        if (p1.pct > 60 && Math.random() < smashChance + 0.15) {
          tryMove(p2, 'smash');
        } else if (Math.random() < smashChance * 0.6) {
          tryMove(p2, 'smash');
        } else {
          tryMove(p2, 'atk');
        }
      } else if (dist < 130 && Math.abs(dx) < 110 && Math.random() < 0.18 && difficulty === 'normal') {
        p2.facing = dx >= 0 ? 1 : -1;
        tryMove(p2, 'smash');
      }
    }
  }

  function updateCamera(dt) {
    const midX = (p1.x + p2.x) * 0.42;
    const midY = Math.min(30, (p1.y + p2.y) * 0.35 - 10);
    const spanX = Math.max(660, Math.abs(p1.x - p2.x) + 340);
    const spanY = Math.max(410, Math.abs(p1.y - p2.y) + 270);
    const targetZoom = Math.max(0.56, Math.min(1.18, Math.min(viewW / spanX, (viewH * 0.86) / spanY)));

    const k = Math.min(1, dt * 6);
    cam.x += (midX - cam.x) * k;
    cam.y += (midY - cam.y) * k;
    cam.zoom += (targetZoom - cam.zoom) * k;
  }

  // ---------- Rendering ----------
  function drawStage() {
    // Distant cosmic ring
    ctx.save();
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 10, 420, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Platforms
    PLATFORMS.forEach((p, idx) => {
      if (p.solid) {
        // Under-island tapered hull
        ctx.fillStyle = '#15193a';
        ctx.beginPath();
        ctx.moveTo(p.x + 8, p.y + p.h);
        ctx.lineTo(p.x + p.w - 8, p.y + p.h);
        ctx.lineTo(p.x + p.w - 75, p.y + p.h + 95);
        ctx.lineTo(p.x + 75, p.y + p.h + 95);
        ctx.closePath();
        ctx.fill();

        const grad = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
        grad.addColorStop(0, '#303974');
        grad.addColorStop(1, '#181c42');
        ctx.fillStyle = grad;
        ctx.fillRect(p.x, p.y, p.w, p.h);

        // Glowing top deck
        ctx.fillStyle = '#5ce1e6';
        ctx.fillRect(p.x, p.y, p.w, 6);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(p.x, p.y, 18, 6);
        ctx.fillRect(p.x + p.w - 18, p.y, 18, 6);
      } else {
        ctx.fillStyle = idx === 3 ? 'rgba(255, 209, 102, 0.8)' : 'rgba(148, 170, 255, 0.72)';
        ctx.beginPath();
        ctx.roundRect(p.x, p.y, p.w, p.h, 6);
        ctx.fill();
      }
    });

    // Subtle blast-zone edge warning
    ctx.strokeStyle = 'rgba(255, 92, 138, 0.16)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 14]);
    ctx.strokeRect(BLAST.left, BLAST.top, BLAST.right - BLAST.left, BLAST.bottom - BLAST.top);
    ctx.setLineDash([]);
  }

  function drawFighter(f) {
    if (f.invuln > 0 && Math.floor(f.invuln * 14) % 2 === 0) return;

    ctx.save();
    ctx.translate(f.x, f.y);

    // Shadow on platform beneath
    if (f.onGround) {
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(0, f.h / 2 + 1, 20, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const sx = (2 - f.squash) * f.facing;
    const sy = f.squash;
    ctx.scale(sx, sy);

    // Capitán Perú animated sprite for Player 1
    if (f.id === 'p1' && capReady) {
      const frame = CAP_FRAMES[pickCapFrame(f)];
      const [fx, fy, fw, fh, ax] = frame;
      const dw = fw * CAP_SCALE;
      const dh = fh * CAP_SCALE;
      const drawX = -dw * ax;
      const drawY = f.h / 2 + 3 - dh;

      if (f.flash > 0) ctx.globalAlpha = 0.65 + Math.sin(f.flash * 70) * 0.35;
      ctx.drawImage(capImg, fx, fy, fw, fh, drawX, drawY, dw, dh);
      ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }

    // Cape / scarf wave
    const capeWave = Math.sin(f.animT * 10 + (f.id === 'p1' ? 0 : 2)) * 6;
    ctx.fillStyle = f.accent;
    ctx.beginPath();
    ctx.moveTo(-6, -12);
    ctx.lineTo(-24, 6 + capeWave);
    ctx.lineTo(-14, 18 + capeWave * 0.5);
    ctx.lineTo(-2, 4);
    ctx.closePath();
    ctx.fill();

    // Body
    ctx.fillStyle = f.flash > 0 ? '#ffffff' : f.color;
    ctx.beginPath();
    ctx.roundRect(-14, -14, 28, 36, 10);
    ctx.fill();

    // Head / helmet
    ctx.beginPath();
    ctx.arc(0, -18, 13, 0, Math.PI * 2);
    ctx.fill();

    // Visor / eyes facing forward
    ctx.fillStyle = '#070816';
    ctx.fillRect(1, -22, 11, 6);
    ctx.fillStyle = f.flash > 0 ? '#fff' : f.accent;
    ctx.fillRect(6, -21, 5, 4);

    // Hat/horn accent to differentiate silhouettes
    ctx.fillStyle = f.accent;
    if (f.id === 'p1') {
      ctx.beginPath();
      ctx.moveTo(-12, -26);
      ctx.lineTo(-2, -41);
      ctx.lineTo(10, -26);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(-9, -27);
      ctx.lineTo(-14, -39);
      ctx.lineTo(-2, -29);
      ctx.moveTo(4, -28);
      ctx.lineTo(12, -39);
      ctx.lineTo(10, -25);
      ctx.closePath();
      ctx.fill();
    }

    // Active attack arc
    if (f.move) {
      const m = f.move;
      if (f.moveTime < m.windup) {
        // Charge glint
        ctx.fillStyle = m.color;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(10, -4, 7 + Math.sin(f.moveTime * 60) * 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.moveTime <= m.windup + m.active) {
        ctx.strokeStyle = m.color;
        ctx.lineWidth = m.name === 'smash' ? 14 : 9;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        if (m.name === 'upb') {
          ctx.arc(6, -12, 34, -Math.PI * 0.9, Math.PI * 0.15);
        } else {
          ctx.arc(10, -2, m.name === 'smash' ? 50 : 38, -Math.PI * 0.45, Math.PI * 0.35);
        }
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, viewW, viewH);

    // Background stars (parallax)
    ctx.save();
    for (const s of stars) {
      const px = ((s.x - cam.x * 0.18 + viewW * 1.5) % viewW + viewW) % viewW;
      const py = ((s.y - cam.y * 0.18 + viewH * 1.5) % viewH + viewH) % viewH;
      ctx.fillStyle = `rgba(210, 224, 255, ${s.a})`;
      ctx.beginPath();
      ctx.arc(px, py, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const sx = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.2 ? (Math.random() - 0.5) * shake : 0;

    ctx.save();
    ctx.translate(viewW / 2 + sx, viewH * 0.46 + sy);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    drawStage();

    // KO blast beams
    for (const b of blasts) {
      const a = b.life / b.maxLife;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.color;
      ctx.globalAlpha = a * 0.7;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(520, -90 * a);
      ctx.lineTo(520, 90 * a);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawFighter(p2);
    drawFighter(p1);

    // Particles
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Damage floaters
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const fl of floaters) {
      ctx.globalAlpha = Math.max(0, fl.life / 0.65);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // ---------- Main Loop ----------
  function tick(now) {
    const dt = Math.min(0.033, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;

    if (shake > 0) shake *= Math.pow(0.0015, dt);

    if (state === 'playing') {
      if (hitstop > 0) {
        hitstop = Math.max(0, hitstop - dt);
      } else {
        matchTime += dt;
        const p1Dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        updateAI(dt);
        updateFighter(p1, dt, p1Dir);
        if (state === 'playing') updateFighter(p2, dt, aiDir);
        if (state === 'playing') {
          checkHitbox(p1, p2);
          checkHitbox(p2, p1);
        }
        updateCamera(dt);
      }
    }

    // Visual effects always tick
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.25, dt);
      pt.vy *= Math.pow(0.25, dt);
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }
    for (let i = blasts.length - 1; i >= 0; i--) {
      blasts[i].life -= dt;
      if (blasts[i].life <= 0) blasts.splice(i, 1);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      floaters[i].y -= 42 * dt;
      floaters[i].life -= dt;
      if (floaters[i].life <= 0) floaters.splice(i, 1);
    }

    if (!p1) {
      p1 = makeFighter('p1', -150, '#5ce1e6', '#ffd166', 1);
      p2 = makeFighter('p2', 150, '#ff5c8a', '#c084fc', -1);
      cam = { x: 0, y: -15, zoom: Math.min(1, viewW / 760) };
    }
    render();
    requestAnimationFrame(tick);
  }

  // ---------- UI Wiring ----------
  diffBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      difficulty = btn.dataset.diff;
      diffBtns.forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  startBtn.addEventListener('click', startMatch);

  muteBtn.addEventListener('click', () => {
    muted = !muted;
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  requestAnimationFrame(tick);
})();
