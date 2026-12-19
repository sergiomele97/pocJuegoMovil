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
  const comboEl = document.getElementById("combo-val");
  const manaFillEl = document.getElementById("mana-fill");
  const pulseBtn = document.getElementById("pulse-btn");
  const startBtn = document.getElementById("start-btn");
  const muteBtn = document.getElementById("mute-btn");

  const BEST_KEY = "sorcerer_poc_best_v1";

  let width = 360;
  let height = 640;
  let dpr = 1;

  // Game state
  let running = false;
  let holding = false;
  let score = 0;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  let combo = 1;
  let comboTimer = 0;
  let mana = 0;
  let elapsed = 0;
  let speed = 220;
  let spawnTimer = 0;
  let noteTimer = 0;
  let screenShake = 0;
  let lastTime = 0;

  const player = {
    x: 86,
    y: 300,
    vy: 0,
    radius: 15,
    tilt: 0,
  };

  let stars = [];
  let obstacles = [];
  let notes = [];
  let particles = [];
  let shockwaves = [];

  // --- Procedural Web Audio (Banjo-Cosmic Riff + SFX) ---
  let audioCtx = null;
  let muted = false;
  let musicTimer = 0;
  let stepIndex = 0;

  // 7/4-inspired progressive arpeggio pattern (frequencies in Hz)
  const RIFF_NOTES = [
    220.0, 261.63, 329.63, 392.0, 329.63, 293.66, 246.94,
    220.0, 261.63, 329.63, 440.0, 392.0, 329.63, 293.66,
    196.0, 246.94, 293.66, 392.0, 329.63, 293.66, 246.94,
    174.61, 220.0, 261.63, 349.23, 329.63, 261.63, 220.0,
  ];

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playPluck(freq, duration = 0.22, gainPeak = 0.08) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const filter = audioCtx.createBiquadFilter();
    const gain = audioCtx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playBass(freq) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * 0.5, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  function playNotePickup(comboLevel) {
    const base = 523.25 * Math.pow(1.06, Math.min(comboLevel, 10));
    playPluck(base, 0.25, 0.11);
  }

  function playPulseSfx() {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.45);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  function playCrashSfx() {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.35);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  // --- Layout & Initialization ---
  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, rect.width);
    height = Math.max(480, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    player.x = Math.round(width * 0.23);
    if (!running) {
      player.y = height * 0.5;
    }
    initStars();
  }

  function initStars() {
    stars = Array.from({ length: 65 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.7 + Math.random() * 1.9,
      layer: 0.3 + Math.random() * 0.9,
      alpha: 0.35 + Math.random() * 0.65,
    }));
  }

  function resetGame() {
    score = 0;
    combo = 1;
    comboTimer = 0;
    mana = 35;
    elapsed = 0;
    speed = 225;
    spawnTimer = 0.6;
    noteTimer = 0.3;
    screenShake = 0;
    stepIndex = 0;
    musicTimer = 0;

    player.y = height * 0.5;
    player.vy = 0;
    player.tilt = 0;

    obstacles = [];
    notes = [];
    particles = [];
    shockwaves = [];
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
    holding = false;
    screenShake = 14;
    playCrashSfx();
    spawnBurst(player.x, player.y, "#ff5c8a", 26);

    const final = Math.floor(score);
    if (final > bestScore) {
      bestScore = final;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }

    overlayTitle.innerHTML = "Fin del<br /><span>Viaje</span>";
    overlaySubtitle.textContent = "Los monolitos cósmicos detuvieron al hechicero.";
    finalScoreEl.textContent = String(final);
    bestScoreEl.textContent = String(bestScore);
    gameoverStats.classList.remove("hidden");
    startBtn.textContent = "REINTENTAR";

    hud.classList.add("hidden");
    overlay.classList.remove("hidden");
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(score));
    comboEl.textContent = `x${combo}`;
    manaFillEl.style.width = `${Math.min(100, Math.floor(mana))}%`;
    pulseBtn.disabled = mana < 100;
  }

  function triggerPulse() {
    if (!running || mana < 100) return;
    mana = 0;
    screenShake = 10;
    playPulseSfx();

    shockwaves.push({
      x: player.x,
      y: player.y,
      r: 20,
      maxR: Math.max(width, height) * 1.1,
      alpha: 1,
    });

    // Shatter active obstacles for bonus points
    let destroyed = 0;
    obstacles.forEach((ob) => {
      destroyed += 1;
      spawnBurst(ob.x, ob.y, "#5ce1e6", 14);
    });
    obstacles = [];
    score += destroyed * 25 * combo;
    updateHud();
  }

  function spawnObstacle() {
    const type = Math.random() < 0.38 ? "pillar" : "asteroid";
    if (type === "asteroid") {
      const r = 18 + Math.random() * 18;
      obstacles.push({
        type,
        x: width + r + 20,
        y: 55 + Math.random() * (height - 110),
        r,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 2.6,
        vy: (Math.random() - 0.5) * 42,
      });
    } else {
      const w = 34;
      const h = 85 + Math.random() * 75;
      const fromTop = Math.random() < 0.5;
      obstacles.push({
        type,
        x: width + w + 20,
        y: fromTop ? h * 0.5 + 16 : height - h * 0.5 - 16,
        w,
        h,
        r: w * 0.5,
        rot: 0,
        rotSpeed: 0,
        vy: 0,
      });
    }
  }

  function spawnNote() {
    notes.push({
      x: width + 24,
      y: 70 + Math.random() * (height - 140),
      r: 11,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const mag = 50 + Math.random() * 190;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        r: 2 + Math.random() * 3,
        color,
      });
    }
  }

  // --- Update Loop ---
  function update(dt) {
    elapsed += dt;
    speed = Math.min(440, 225 + elapsed * 4.2);

    if (screenShake > 0) {
      screenShake = Math.max(0, screenShake - dt * 32);
    }

    // Starfield
    stars.forEach((s) => {
      s.x -= speed * 0.28 * s.layer * dt;
      if (s.x < -4) {
        s.x = width + 4;
        s.y = Math.random() * height;
      }
    });

    // Particles & Shockwaves always animate
    particles = particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      return p.life > 0;
    });

    shockwaves = shockwaves.filter((sw) => {
      sw.r += 780 * dt;
      sw.alpha = Math.max(0, 1 - sw.r / sw.maxR);
      return sw.r < sw.maxR;
    });

    if (!running) return;

    // Music sequencer (~148 BPM 16th/8th feel)
    musicTimer += dt;
    const stepDur = 0.175;
    if (musicTimer >= stepDur) {
      musicTimer -= stepDur;
      const freq = RIFF_NOTES[stepIndex % RIFF_NOTES.length];
      playPluck(freq, 0.2, 0.065);
      if (stepIndex % 7 === 0) {
        playBass(freq);
      }
      stepIndex += 1;
    }

    // Player physics (one-thumb hold to ascend)
    const gravity = 1080;
    const thrust = -1680;
    player.vy += (holding ? thrust : gravity) * dt;
    player.vy = Math.max(-420, Math.min(460, player.vy));
    player.y += player.vy * dt;
    player.tilt = Math.max(-0.45, Math.min(0.45, player.vy / 650));

    // Trail particles
    if (Math.random() < 0.75) {
      particles.push({
        x: player.x - 14,
        y: player.y + (Math.random() - 0.5) * 8,
        vx: -speed * 0.45,
        vy: (Math.random() - 0.5) * 30,
        life: 0.28,
        maxLife: 0.28,
        r: holding ? 3.5 : 2.2,
        color: holding ? "#ffd166" : "#5ce1e6",
      });
    }

    // Bounds check (soft bounce or crash? Soft ceiling/floor clamp with spark, or crash—let's clamp safely so transit play feels fair!)
    if (player.y < 24) {
      player.y = 24;
      player.vy = 20;
    } else if (player.y > height - 24) {
      player.y = height - 24;
      player.vy = -20;
    }

    // Score & combo decay
    score += dt * 12 * combo;
    if (combo > 1) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        combo = 1;
      }
    }

    // Spawners
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacle();
      const baseInterval = Math.max(0.55, 1.35 - elapsed * 0.015);
      spawnTimer = baseInterval * (0.75 + Math.random() * 0.5);
    }

    noteTimer -= dt;
    if (noteTimer <= 0) {
      spawnNote();
      noteTimer = 0.75 + Math.random() * 0.65;
    }

    // Update obstacles + collisions
    for (let i = obstacles.length - 1; i >= 0; i -= 1) {
      const ob = obstacles[i];
      ob.x -= speed * dt;
      ob.y += ob.vy * dt;
      ob.rot += ob.rotSpeed * dt;

      if (ob.type === "asteroid") {
        const dx = player.x - ob.x;
        const dy = player.y - ob.y;
        const hitDist = player.radius * 0.8 + ob.r * 0.82;
        if (dx * dx + dy * dy < hitDist * hitDist) {
          endGame();
          return;
        }
      } else {
        const halfW = ob.w * 0.5;
        const halfH = ob.h * 0.5;
        const closestX = Math.max(ob.x - halfW, Math.min(player.x, ob.x + halfW));
        const closestY = Math.max(ob.y - halfH, Math.min(player.y, ob.y + halfH));
        const dx = player.x - closestX;
        const dy = player.y - closestY;
        if (dx * dx + dy * dy < (player.radius * 0.82) ** 2) {
          endGame();
          return;
        }
      }

      if (ob.x < -80) {
        obstacles.splice(i, 1);
      }
    }

    // Update starlight notes
    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const n = notes[i];
      n.x -= speed * dt;
      n.phase += dt * 5;
      const ny = n.y + Math.sin(n.phase) * 8;

      const dx = player.x - n.x;
      const dy = player.y - ny;
      const pickDist = player.radius + n.r + 8;
      if (dx * dx + dy * dy < pickDist * pickDist) {
        combo = Math.min(12, combo + 1);
        comboTimer = 4.2;
        score += 30 * combo;
        mana = Math.min(100, mana + 22);
        playNotePickup(combo);
        spawnBurst(n.x, ny, "#ffd166", 12);
        notes.splice(i, 1);
        continue;
      }

      if (n.x < -40) {
        notes.splice(i, 1);
      }
    }

    updateHud();
  }

  // --- Render Loop ---
  function draw() {
    ctx.save();
    if (screenShake > 0) {
      const sx = (Math.random() - 0.5) * screenShake;
      const sy = (Math.random() - 0.5) * screenShake;
      ctx.translate(sx, sy);
    }

    // Background nebula
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#090b24");
    grad.addColorStop(0.55, "#111438");
    grad.addColorStop(1, "#060714");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Stars
    stars.forEach((s) => {
      ctx.fillStyle = `rgba(225, 235, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    });

    // Shockwaves
    shockwaves.forEach((sw) => {
      ctx.strokeStyle = `rgba(92, 225, 230, ${sw.alpha})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Starlight Notes
    notes.forEach((n) => {
      const ny = n.y + Math.sin(n.phase) * 8;
      ctx.save();
      ctx.translate(n.x, ny);
      ctx.fillStyle = "#ffd166";
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(0, 0, n.r, 0, Math.PI * 2);
      ctx.fill();

      // Inner musical note / star core
      ctx.fillStyle = "#fff8dc";
      ctx.beginPath();
      ctx.arc(0, 0, n.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Obstacles
    obstacles.forEach((ob) => {
      ctx.save();
      ctx.translate(ob.x, ob.y);
      ctx.rotate(ob.rot);
      if (ob.type === "asteroid") {
        ctx.fillStyle = "#2b2548";
        ctx.strokeStyle = "#a855f7";
        ctx.lineWidth = 2;
        ctx.beginPath();
        const sides = 7;
        for (let i = 0; i < sides; i += 1) {
          const a = (i / sides) * Math.PI * 2;
          const rad = ob.r * (i % 2 === 0 ? 1 : 0.78);
          if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = "#1a1f3d";
        ctx.strokeStyle = "#ff5c8a";
        ctx.lineWidth = 2;
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);

        // Glowing rune stripe
        ctx.fillStyle = "rgba(255, 92, 138, 0.35)";
        ctx.fillRect(-4, -ob.h * 0.35, 8, ob.h * 0.7);
      }
      ctx.restore();
    });

    // Particles
    particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Player (The Sorcerer)
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.tilt);

    // Banjo-staff / comet board
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-20, 6);
    ctx.lineTo(20, 2);
    ctx.stroke();

    // Cloak & Wizard Hat
    ctx.fillStyle = "#6d28d9";
    ctx.beginPath();
    ctx.moveTo(-12, 8);
    ctx.lineTo(0, -14);
    ctx.lineTo(12, 8);
    ctx.closePath();
    ctx.fill();

    // Pointed Hat
    ctx.fillStyle = "#4c1d95";
    ctx.beginPath();
    ctx.moveTo(-11, -7);
    ctx.lineTo(0, -24);
    ctx.lineTo(10, -7);
    ctx.closePath();
    ctx.fill();

    // Glowing Visor / Eyes
    ctx.fillStyle = "#5ce1e6";
    ctx.shadowColor = "#5ce1e6";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(4, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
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

  // --- Controls ---
  function setHolding(state) {
    if (!running) return;
    holding = state;
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    ensureAudio();
    setHolding(true);
  });
  window.addEventListener("pointerup", () => setHolding(false));
  window.addEventListener("pointercancel", () => setHolding(false));

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      if (!running && !overlay.classList.contains("hidden")) {
        startGame();
      } else {
        setHolding(true);
      }
    } else if (e.code === "KeyE" || e.code === "Enter") {
      triggerPulse();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      setHolding(false);
    }
  });

  pulseBtn.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    triggerPulse();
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
