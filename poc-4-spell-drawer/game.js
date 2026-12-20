(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hud = document.getElementById("hud");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const gameoverStats = document.getElementById("gameover-stats");
  const finalScoreEl = document.getElementById("final-score");
  const bestScoreEl = document.getElementById("best-score");
  const scoreEl = document.getElementById("score-val");
  const waveEl = document.getElementById("wave-val");
  const hpEl = document.getElementById("hp-val");
  const spellToast = document.getElementById("spell-toast");
  const startBtn = document.getElementById("start-btn");
  const muteBtn = document.getElementById("mute-btn");

  const BEST_KEY = "sorcerer_spell_drawer_poc4_best_v1";

  let width = 360;
  let height = 640;
  let dpr = 1;

  let running = false;
  let score = 0;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  let wave = 1;
  let elapsed = 0;
  let spawnTimer = 0.8;
  let screenShake = 0;
  let toastTimer = 0;
  let lastTime = 0;

  const player = {
    x: 180,
    y: 320,
    vx: 0,
    vy: 0,
    radius: 16,
    speed: 215,
    hp: 4,
    maxHp: 4,
    invuln: 0,
    shieldTimer: 0,
    facing: 0,
    moving: false,
  };

  // Sprite sheet: 4 animation frames per direction, 8 directions total.
  // Rows run clockwise from down: down, down-right, right, up-right,
  // up, up-left, left, down-left. Each source cell is 176x176 pixels.
  const SPRITE_FRAME_SIZE = 176;
  const SPRITE_DRAW_SIZE = 60;
  let sorcererSprite = null;

  function isSheetBackground(r, g, b) {
    const min = Math.min(r, g, b);
    const max = Math.max(r, g, b);
    const brightness = (r + g + b) / 3;
    return max - min < 48 && brightness > 65 && brightness < 246;
  }

  function removeConnectedSheetBackground(image) {
    const surface = document.createElement("canvas");
    surface.width = image.naturalWidth;
    surface.height = image.naturalHeight;
    const surfaceCtx = surface.getContext("2d", { willReadFrequently: true });
    surfaceCtx.drawImage(image, 0, 0);

    const pixels = surfaceCtx.getImageData(0, 0, surface.width, surface.height);
    const { data, width: imageWidth, height: imageHeight } = pixels;
    const queue = new Uint32Array(imageWidth * imageHeight);
    let head = 0;
    let tail = 0;

    const enqueueIfBackground = (index) => {
      const offset = index * 4;
      if (data[offset + 3] === 0 || !isSheetBackground(data[offset], data[offset + 1], data[offset + 2])) return;
      data[offset + 3] = 0;
      queue[tail++] = index;
    };

    for (let x = 0; x < imageWidth; x += 1) {
      enqueueIfBackground(x);
      enqueueIfBackground((imageHeight - 1) * imageWidth + x);
    }
    for (let y = 1; y < imageHeight - 1; y += 1) {
      enqueueIfBackground(y * imageWidth);
      enqueueIfBackground(y * imageWidth + imageWidth - 1);
    }

    while (head < tail) {
      const index = queue[head++];
      const x = index % imageWidth;
      if (x > 0) enqueueIfBackground(index - 1);
      if (x + 1 < imageWidth) enqueueIfBackground(index + 1);
      if (index >= imageWidth) enqueueIfBackground(index - imageWidth);
      if (index + imageWidth < imageWidth * imageHeight) enqueueIfBackground(index + imageWidth);
    }

    surfaceCtx.putImageData(pixels, 0, 0);
    return surface;
  }

  const sorcererSheet = new Image();
  sorcererSheet.onload = () => {
    sorcererSprite = removeConnectedSheetBackground(sorcererSheet);
  };
  sorcererSheet.src = "../Gemini_Generated_Image_b8c56fa184da8c6b.png";

  // Virtual Joystick (bottom-left)
  const joy = {
    pointerId: null,
    baseX: 84,
    baseY: 520,
    curX: 84,
    curY: 520,
    maxR: 48,
    dx: 0,
    dy: 0,
  };

  // Spell Drawing Stroke
  const stroke = {
    pointerId: null,
    points: [],
  };

  const keys = {};

  let stars = [];
  let enemies = [];
  let projectiles = [];
  let lightningArcs = [];
  let pickups = [];
  let particles = [];
  let shockwaves = [];

  // --- Procedural Web Audio (Banjo-Cosmic Riff + Spell SFX) ---
  let audioCtx = null;
  let muted = false;
  let musicTimer = 0;
  let stepIndex = 0;

  const RIFF_NOTES = [
    220.0, 261.63, 329.63, 392.0, 329.63, 293.66, 246.94,
    220.0, 261.63, 329.63, 440.0, 392.0, 329.63, 293.66,
    196.0, 246.94, 293.66, 392.0, 329.63, 293.66, 246.94,
    174.61, 220.0, 261.63, 349.23, 329.63, 261.63, 220.0,
  ];

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playTone(freq, type = "triangle", duration = 0.2, peak = 0.08, endFreq = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, rect.width);
    height = Math.max(480, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    joy.baseX = 82;
    joy.baseY = height - 96;
    if (joy.pointerId === null) {
      joy.curX = joy.baseX;
      joy.curY = joy.baseY;
    }

    if (!running) {
      player.x = width * 0.5;
      player.y = height * 0.45;
    }
    initStars();
  }

  function initStars() {
    stars = Array.from({ length: 70 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.6 + Math.random() * 1.8,
      alpha: 0.25 + Math.random() * 0.7,
    }));
  }

  function resetGame() {
    score = 0;
    wave = 1;
    elapsed = 0;
    spawnTimer = 0.6;
    screenShake = 0;
    toastTimer = 0;
    musicTimer = 0;
    stepIndex = 0;

    player.x = width * 0.5;
    player.y = height * 0.48;
    player.hp = player.maxHp;
    player.invuln = 0;
    player.shieldTimer = 0;

    enemies = [];
    projectiles = [];
    lightningArcs = [];
    pickups = [];
    particles = [];
    shockwaves = [];
    stroke.points = [];
    stroke.pointerId = null;
    updateHud();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    running = true;
    overlay.classList.add("hidden");
    hud.classList.remove("hidden");
  }

  function endGame() {
    running = false;
    joy.pointerId = null;
    joy.dx = 0;
    joy.dy = 0;
    stroke.pointerId = null;
    stroke.points = [];
    playTone(150, "sawtooth", 0.4, 0.14, 38);

    const final = Math.floor(score);
    if (final > bestScore) {
      bestScore = final;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }

    overlayTitle.innerHTML = "Fin del<br /><span>Viaje</span>";
    overlaySubtitle.textContent = `Alcanzaste la oleada ${wave}.`;
    finalScoreEl.textContent = String(final);
    bestScoreEl.textContent = String(bestScore);
    gameoverStats.classList.remove("hidden");
    startBtn.textContent = "REINTENTAR";

    hud.classList.add("hidden");
    overlay.classList.remove("hidden");
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(score));
    waveEl.textContent = String(wave);
    hpEl.textContent = "❤️".repeat(Math.max(0, player.hp)) || "💀";
  }

  function showToast(text) {
    spellToast.textContent = text;
    spellToast.classList.remove("hidden");
    toastTimer = 1.1;
  }

  function spawnBurst(x, y, color, count = 12) {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const m = 45 + Math.random() * 170;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * m,
        vy: Math.sin(a) * m,
        life: 0.3 + Math.random() * 0.3,
        maxLife: 0.6,
        r: 2 + Math.random() * 3,
        color,
      });
    }
  }

  function findNearestEnemy(fromX, fromY) {
    let best = null;
    let bestD2 = Infinity;
    enemies.forEach((e) => {
      const dx = e.x - fromX;
      const dy = e.y - fromY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    });
    return best;
  }

  // --- Geometric Gesture Recognizer ---
  function classifyAndCast(points) {
    if (!running || points.length < 2) {
      castSpark(player.x, player.y);
      return;
    }

    // Resample / compute metrics
    let totalLen = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (i > 0) {
        totalLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
      }
    }

    if (totalLen < 24) {
      castSpark(points[points.length - 1].x, points[points.length - 1].y);
      return;
    }

    const start = points[0];
    const end = points[points.length - 1];
    const directDist = Math.hypot(end.x - start.x, end.y - start.y);
    const bboxW = maxX - minX;
    const bboxH = maxY - minY;
    const bboxDiag = Math.hypot(bboxW, bboxH);
    const straightness = directDist / totalLen;

    // Count sharp turns on a simplified polyline
    const simplified = [points[0]];
    for (let i = 1; i < points.length; i += 1) {
      const prev = simplified[simplified.length - 1];
      if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) >= 16) {
        simplified.push(points[i]);
      }
    }
    if (simplified[simplified.length - 1] !== end) simplified.push(end);

    let sharpTurns = 0;
    for (let i = 1; i < simplified.length - 1; i += 1) {
      const v1x = simplified[i].x - simplified[i - 1].x;
      const v1y = simplified[i].y - simplified[i - 1].y;
      const v2x = simplified[i + 1].x - simplified[i].x;
      const v2y = simplified[i + 1].y - simplified[i].y;
      const n1 = Math.hypot(v1x, v1y);
      const n2 = Math.hypot(v2x, v2y);
      if (n1 > 0 && n2 > 0) {
        const dot = (v1x * v2x + v1y * v2y) / (n1 * n2);
        const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
        if (angle > 0.95) sharpTurns += 1; // > ~55 deg
      }
    }

    // 1) Circle: closed loop with reasonable area
    if (directDist < Math.max(46, bboxDiag * 0.42) && bboxDiag > 45 && totalLen > 120) {
      castNovaShield();
      return;
    }

    // 2) Line: high straightness -> Piercing Ray in drawn direction
    if (straightness > 0.78) {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      castArcaneBolt(angle);
      return;
    }

    // 3) Zigzag: 2+ sharp turns -> Chain Lightning
    if (sharpTurns >= 2) {
      castChainLightning();
      return;
    }

    // 4) V / Peak / Curve -> Homing Starburst
    castHomingStars();
  }

  // --- Spells ---
  function castSpark(targetX, targetY) {
    const nearest = findNearestEnemy(player.x, player.y);
    const angle = nearest
      ? Math.atan2(nearest.y - player.y, nearest.x - player.x)
      : Math.atan2(targetY - player.y, targetX - player.x);

    projectiles.push({
      x: player.x,
      y: player.y,
      vx: Math.cos(angle) * 430,
      vy: Math.sin(angle) * 430,
      r: 6,
      dmg: 1,
      pierce: 1,
      homing: false,
      color: "#a5b4fc",
      life: 1.4,
    });
    playTone(540, "triangle", 0.12, 0.08, 320);
  }

  function castArcaneBolt(angle) {
    showToast("╱ RAYO ESTELAR");
    projectiles.push({
      x: player.x,
      y: player.y,
      vx: Math.cos(angle) * 560,
      vy: Math.sin(angle) * 560,
      r: 10,
      dmg: 3,
      pierce: 5,
      homing: false,
      color: "#5ce1e6",
      life: 1.5,
    });
    spawnBurst(player.x, player.y, "#5ce1e6", 10);
    playTone(680, "sawtooth", 0.22, 0.1, 190);
  }

  function castNovaShield() {
    showToast("○ ESCUDO NOVA");
    player.shieldTimer = 4.5;
    screenShake = 6;
    shockwaves.push({
      x: player.x,
      y: player.y,
      r: 18,
      maxR: 155,
      alpha: 1,
      color: "#a855f7",
    });

    // Push & damage nearby enemies
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const d = Math.hypot(dx, dy);
      if (d < 160) {
        e.hp -= 2;
        if (d > 0) {
          e.x += (dx / d) * 65;
          e.y += (dy / d) * 65;
        }
        if (e.hp <= 0) killEnemy(i);
      }
    }
    playTone(320, "sine", 0.35, 0.14, 640);
  }

  function castHomingStars() {
    showToast("∧ LLUVIA DE ESTRELLAS");
    for (let i = -1; i <= 1; i += 1) {
      const a = player.facing + i * 0.55;
      projectiles.push({
        x: player.x,
        y: player.y,
        vx: Math.cos(a) * 300,
        vy: Math.sin(a) * 300,
        r: 8,
        dmg: 2,
        pierce: 1,
        homing: true,
        color: "#ffd166",
        life: 2.6,
      });
    }
    playTone(784, "triangle", 0.24, 0.11, 1046);
  }

  function castChainLightning() {
    showToast("⚡ CADENA DE RAYOS");
    if (enemies.length === 0) {
      playTone(440, "sawtooth", 0.15, 0.08, 220);
      return;
    }

    screenShake = 8;
    const hitSet = new Set();
    let curX = player.x;
    let curY = player.y;
    const segments = [];

    for (let hop = 0; hop < 4; hop += 1) {
      let bestIdx = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < enemies.length; i += 1) {
        if (hitSet.has(i)) continue;
        const dx = enemies[i].x - curX;
        const dy = enemies[i].y - curY;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2 && d2 < 260 * 260) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      hitSet.add(bestIdx);
      const target = enemies[bestIdx];
      segments.push({ x1: curX, y1: curY, x2: target.x, y2: target.y });
      curX = target.x;
      curY = target.y;
      spawnBurst(target.x, target.y, "#5ce1e6", 10);
    }

    if (segments.length > 0) {
      lightningArcs.push({ segments, life: 0.25, maxLife: 0.25 });
    }

    // Apply damage in reverse index order
    const indices = Array.from(hitSet).sort((a, b) => b - a);
    indices.forEach((idx) => {
      enemies[idx].hp -= 3;
      if (enemies[idx].hp <= 0) killEnemy(idx);
    });

    playTone(920, "sawtooth", 0.26, 0.11, 240);
  }

  function killEnemy(index) {
    const e = enemies[index];
    score += e.points;
    spawnBurst(e.x, e.y, e.color, 14);
    if (Math.random() < 0.28) {
      pickups.push({
        x: e.x,
        y: e.y,
        r: 9,
        phase: Math.random() * Math.PI * 2,
      });
    }
    enemies.splice(index, 1);
  }

  function spawnEnemy() {
    const side = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (side === 0) {
      x = Math.random() * width;
      y = -24;
    } else if (side === 1) {
      x = width + 24;
      y = Math.random() * height;
    } else if (side === 2) {
      x = Math.random() * width;
      y = height + 24;
    } else {
      x = -24;
      y = Math.random() * height;
    }

    const heavy = Math.random() < Math.min(0.4, 0.12 + wave * 0.04);
    enemies.push({
      x,
      y,
      r: heavy ? 20 : 14,
      hp: heavy ? 4 + Math.floor(wave * 0.5) : 2,
      speed: heavy ? 58 + wave * 4 : 88 + wave * 6,
      points: heavy ? 40 : 20,
      color: heavy ? "#ff5c8a" : "#a855f7",
      rot: Math.random() * Math.PI * 2,
    });
  }

  // --- Update Loop ---
  function update(dt) {
    elapsed += dt;
    wave = 1 + Math.floor(elapsed / 22);

    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 28);
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) spellToast.classList.add("hidden");
    }

    particles = particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      return p.life > 0;
    });

    shockwaves = shockwaves.filter((sw) => {
      sw.r += 560 * dt;
      sw.alpha = Math.max(0, 1 - sw.r / sw.maxR);
      return sw.r < sw.maxR;
    });

    lightningArcs = lightningArcs.filter((arc) => {
      arc.life -= dt;
      return arc.life > 0;
    });

    if (!running) return;

    // Procedural banjo-cosmic riff
    musicTimer += dt;
    if (musicTimer >= 0.18) {
      musicTimer -= 0.18;
      const freq = RIFF_NOTES[stepIndex % RIFF_NOTES.length];
      playTone(freq, "triangle", 0.2, 0.055);
      if (stepIndex % 7 === 0) playTone(freq * 0.5, "sine", 0.34, 0.07);
      stepIndex += 1;
    }

    // Combine Virtual Joystick + Keyboard
    let mx = joy.dx;
    let my = joy.dy;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    if (keys.KeyW || keys.ArrowUp) my -= 1;
    if (keys.KeyS || keys.ArrowDown) my += 1;

    const mag = Math.hypot(mx, my);
    player.moving = mag > 0.15;
    if (mag > 1) {
      mx /= mag;
      my /= mag;
    }

    player.x += mx * player.speed * dt;
    player.y += my * player.speed * dt;
    player.x = Math.max(24, Math.min(width - 24, player.x));
    player.y = Math.max(64, Math.min(height - 32, player.y));

    if (mag > 0.15) {
      player.facing = Math.atan2(my, mx);
      if (Math.random() < 0.45) {
        particles.push({
          x: player.x,
          y: player.y + 8,
          vx: -mx * 40,
          vy: -my * 40,
          life: 0.25,
          maxLife: 0.25,
          r: 2.5,
          color: "#5ce1e6",
        });
      }
    }

    if (player.invuln > 0) player.invuln -= dt;
    if (player.shieldTimer > 0) player.shieldTimer -= dt;

    // Spawn enemies
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEnemy();
      spawnTimer = Math.max(0.42, 1.55 - wave * 0.11);
    }

    // Update projectiles
    for (let i = projectiles.length - 1; i >= 0; i -= 1) {
      const pr = projectiles[i];
      pr.life -= dt;
      if (pr.homing && enemies.length > 0) {
        const target = findNearestEnemy(pr.x, pr.y);
        if (target) {
          const desired = Math.atan2(target.y - pr.y, target.x - pr.x);
          const curSpeed = Math.hypot(pr.vx, pr.vy);
          const curAngle = Math.atan2(pr.vy, pr.vx);
          let diff = desired - curAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const nextAngle = curAngle + Math.max(-5 * dt, Math.min(5 * dt, diff));
          pr.vx = Math.cos(nextAngle) * curSpeed;
          pr.vy = Math.sin(nextAngle) * curSpeed;
        }
      }

      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      let removed = false;
      for (let j = enemies.length - 1; j >= 0; j -= 1) {
        const e = enemies[j];
        const dx = pr.x - e.x;
        const dy = pr.y - e.y;
        if (dx * dx + dy * dy < (pr.r + e.r) ** 2) {
          e.hp -= pr.dmg;
          spawnBurst(pr.x, pr.y, pr.color, 6);
          if (e.hp <= 0) killEnemy(j);
          pr.pierce -= 1;
          if (pr.pierce <= 0) {
            projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }
      }

      if (!removed && (pr.life <= 0 || pr.x < -40 || pr.x > width + 40 || pr.y < -40 || pr.y > height + 40)) {
        projectiles.splice(i, 1);
      }
    }

    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.x += (dx / d) * e.speed * dt;
      e.y += (dy / d) * e.speed * dt;
      e.rot += dt * 1.8;

      if (d < player.radius + e.r) {
        if (player.shieldTimer > 0) {
          e.hp -= 3;
          e.x -= (dx / d) * 45;
          e.y -= (dy / d) * 45;
          if (e.hp <= 0) killEnemy(i);
        } else if (player.invuln <= 0) {
          player.hp -= 1;
          player.invuln = 1.1;
          screenShake = 12;
          spawnBurst(player.x, player.y, "#ff5c8a", 16);
          playTone(170, "sawtooth", 0.2, 0.12, 70);
          if (player.hp <= 0) {
            endGame();
            return;
          }
        }
      }
    }

    // Pickups
    for (let i = pickups.length - 1; i >= 0; i -= 1) {
      const pk = pickups[i];
      pk.phase += dt * 5;
      const dx = player.x - pk.x;
      const dy = player.y - pk.y;
      if (dx * dx + dy * dy < (player.radius + pk.r + 10) ** 2) {
        score += 35;
        if (player.hp < player.maxHp && Math.random() < 0.35) {
          player.hp += 1;
        }
        playTone(880, "triangle", 0.16, 0.1, 1174);
        spawnBurst(pk.x, pk.y, "#ffd166", 10);
        pickups.splice(i, 1);
      }
    }

    score += dt * 4;
    updateHud();
  }

  // --- Render Loop ---
  function draw() {
    ctx.save();
    if (screenShake > 0) {
      ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
    }

    const grad = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, height * 0.75);
    grad.addColorStop(0, "#15173e");
    grad.addColorStop(1, "#060713");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    stars.forEach((s) => {
      ctx.fillStyle = `rgba(225, 235, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    });

    // Shockwaves
    shockwaves.forEach((sw) => {
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = sw.alpha;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // Pickups
    pickups.forEach((pk) => {
      ctx.save();
      ctx.translate(pk.x, pk.y + Math.sin(pk.phase) * 4);
      ctx.fillStyle = "#ffd166";
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(0, 0, pk.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Projectiles
    projectiles.forEach((pr) => {
      ctx.save();
      ctx.fillStyle = pr.color;
      ctx.shadowColor = pr.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, pr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Chain Lightning
    lightningArcs.forEach((arc) => {
      ctx.save();
      ctx.strokeStyle = "#5ce1e6";
      ctx.shadowColor = "#5ce1e6";
      ctx.shadowBlur = 14;
      ctx.lineWidth = 3;
      ctx.globalAlpha = arc.life / arc.maxLife;
      arc.segments.forEach((seg) => {
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        const midX = (seg.x1 + seg.x2) * 0.5 + (Math.random() - 0.5) * 26;
        const midY = (seg.y1 + seg.y2) * 0.5 + (Math.random() - 0.5) * 26;
        ctx.lineTo(midX, midY);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      });
      ctx.restore();
    });

    // Enemies
    enemies.forEach((e) => {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot);
      ctx.fillStyle = "#221a3d";
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      const sides = e.r > 16 ? 6 : 5;
      for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * e.r, Math.sin(a) * e.r);
        else ctx.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    // Particles
    particles.forEach((p) => {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Player (Sorcerer)
    if (player.invuln <= 0 || Math.floor(elapsed * 16) % 2 === 0) {
      ctx.save();
      ctx.translate(player.x, player.y);

      if (player.shieldTimer > 0) {
        ctx.strokeStyle = "rgba(168, 85, 247, 0.85)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, player.radius + 11, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (sorcererSprite) {
        const direction = ((Math.round((Math.PI / 2 - player.facing) / (Math.PI / 4)) % 8) + 8) % 8;
        const frame = player.moving ? Math.floor(elapsed * 10) % 4 : 0;
        ctx.drawImage(
          sorcererSprite,
          frame * SPRITE_FRAME_SIZE,
          direction * SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          SPRITE_FRAME_SIZE,
          -SPRITE_DRAW_SIZE / 2,
          -SPRITE_DRAW_SIZE / 2,
          SPRITE_DRAW_SIZE,
          SPRITE_DRAW_SIZE
        );
      } else {
        // Fallback while the sprite sheet is loading.
        ctx.fillStyle = "#6d28d9";
        ctx.beginPath();
        ctx.moveTo(-12, 10);
        ctx.lineTo(0, -14);
        ctx.lineTo(12, 10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#4c1d95";
        ctx.beginPath();
        ctx.moveTo(-11, -6);
        ctx.lineTo(0, -24);
        ctx.lineTo(11, -6);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#5ce1e6";
        ctx.shadowColor = "#5ce1e6";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(Math.cos(player.facing) * 4, -2 + Math.sin(player.facing) * 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Active Drawn Spell Ink Trail
    if (stroke.points.length > 1) {
      ctx.save();
      ctx.strokeStyle = "#ffd166";
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 14;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Virtual Joystick UI (drawn cleanly on canvas when running)
    if (running) {
      ctx.save();
      ctx.strokeStyle = "rgba(153, 173, 255, 0.28)";
      ctx.fillStyle = "rgba(15, 19, 44, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(joy.baseX, joy.baseY, joy.maxR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = joy.pointerId !== null ? "rgba(92, 225, 230, 0.85)" : "rgba(153, 173, 255, 0.55)";
      ctx.beginPath();
      ctx.arc(joy.curX, joy.curY, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function loop(ts) {
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // --- Multi-touch Pointer Controls (Joystick + Spell Drawing) ---
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function updateJoystick(x, y) {
    const dx = x - joy.baseX;
    const dy = y - joy.baseY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, joy.maxR);
    const angle = Math.atan2(dy, dx);
    joy.curX = joy.baseX + Math.cos(angle) * clamped;
    joy.curY = joy.baseY + Math.sin(angle) * clamped;
    joy.dx = clamped > 6 ? (Math.cos(angle) * clamped) / joy.maxR : 0;
    joy.dy = clamped > 6 ? (Math.sin(angle) * clamped) / joy.maxR : 0;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!running) return;
    e.preventDefault();
    ensureAudio();
    const pos = getCanvasPos(e);

    const distToJoy = Math.hypot(pos.x - joy.baseX, pos.y - joy.baseY);
    if (joy.pointerId === null && distToJoy <= joy.maxR * 1.65) {
      joy.pointerId = e.pointerId;
      updateJoystick(pos.x, pos.y);
      return;
    }

    if (stroke.pointerId === null) {
      stroke.pointerId = e.pointerId;
      stroke.points = [pos];
    }
  });

  window.addEventListener("pointermove", (e) => {
    if (!running) return;
    const pos = getCanvasPos(e);
    if (e.pointerId === joy.pointerId) {
      updateJoystick(pos.x, pos.y);
    } else if (e.pointerId === stroke.pointerId) {
      stroke.points.push(pos);
    }
  });

  function releasePointer(e) {
    if (e.pointerId === joy.pointerId) {
      joy.pointerId = null;
      joy.curX = joy.baseX;
      joy.curY = joy.baseY;
      joy.dx = 0;
      joy.dy = 0;
    } else if (e.pointerId === stroke.pointerId) {
      const pts = stroke.points;
      stroke.pointerId = null;
      stroke.points = [];
      classifyAndCast(pts);
    }
  }

  window.addEventListener("pointerup", releasePointer);
  window.addEventListener("pointercancel", releasePointer);

  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
  });
  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  startBtn.addEventListener("click", startGame);
  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(loop);
})();
