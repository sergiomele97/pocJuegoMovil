(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const hud = document.getElementById('hud');
  const overlay = document.getElementById('overlay');
  const resultOverlay = document.getElementById('result-overlay');
  const warning = document.getElementById('webgl-warning');
  const distanceEl = document.getElementById('distance');
  const crystalsEl = document.getElementById('crystals');
  const messageEl = document.getElementById('message');
  const startBtn = document.getElementById('start-btn');
  const restartBtn = document.getElementById('restart-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const leftBtn = document.getElementById('left-btn');
  const rightBtn = document.getElementById('right-btn');
  const jumpBtn = document.getElementById('jump-btn');

  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power' })
    || canvas.getContext('experimental-webgl');
  if (!gl) {
    warning.classList.remove('hidden');
    startBtn.disabled = true;
    return;
  }

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec3 aColor;
    uniform mat4 uMvp;
    varying vec3 vColor;
    void main() { gl_Position = uMvp * vec4(aPosition, 1.0); vColor = aColor; }
  `;
  const fragmentSource = `
    precision mediump float;
    varying vec3 vColor;
    uniform float uGlow;
    void main() { gl_FragColor = vec4(vColor * uGlow, 1.0); }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(error || 'Shader compilation failed');
    }
    return shader;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    warning.textContent = 'No se pudo preparar la escena 3D.';
    warning.classList.remove('hidden');
    return;
  }
  gl.useProgram(program);

  const positionLoc = gl.getAttribLocation(program, 'aPosition');
  const colorLoc = gl.getAttribLocation(program, 'aColor');
  const mvpLoc = gl.getUniformLocation(program, 'uMvp');
  const glowLoc = gl.getUniformLocation(program, 'uGlow');
  const meshCache = new Map();

  const mat4 = {
    identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    multiply(a, b) {
      const out = new Float32Array(16);
      for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
        out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return out;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    lookAt(eye, center, up) {
      let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
      let len = Math.hypot(zx, zy, zz) || 1; zx /= len; zy /= len; zz /= len;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      len = Math.hypot(xx, xy, xz) || 1; xx /= len; xy /= len; xz /= len;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
    },
    model(x, y, z, sx, sy, sz, ry = 0, rx = 0) {
      const c = Math.cos(ry), s = Math.sin(ry), cx = Math.cos(rx), sxr = Math.sin(rx);
      return new Float32Array([
        c * sx, 0, -s * sx, 0,
        s * sxr * sy, cx * sy, c * sxr * sy, 0,
        s * cx * sz, -sxr * sz, c * cx * sz, 0,
        x, y, z, 1,
      ]);
    },
  };

  function face(vertices, color, out) {
    const c = color;
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...vertices[i], ...c);
  }

  function createCube() {
    const out = [];
    const faces = [
      [[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]],[.42,.36,.72]],
      [[[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]],[.27,.23,.55]],
      [[[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]],[.7,.58,.95]],
      [[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]],[.19,.17,.38]],
      [[[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]],[.5,.38,.78]],
      [[[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]],[.33,.28,.62]],
    ];
    faces.forEach(([v, color]) => face(v, color, out));
    return new Float32Array(out);
  }

  function createPyramid() {
    const out = [];
    const p = [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[0,.65,0]];
    const colors = [[.36,.23,.67],[.62,.25,.57],[.34,.4,.83],[.62,.45,.82]];
    for (let i = 0; i < 4; i += 1) {
      const a = p[i], b = p[(i + 1) % 4], tip = p[4], col = colors[i];
      out.push(...a,...col,...b,...col,...tip,...col);
    }
    face([p[3],p[2],p[1],p[0]],[.22,.18,.42],out);
    return new Float32Array(out);
  }

  function createCrystal() {
    const out = [];
    const top = [0, .8, 0], bottom = [0, -.8, 0];
    const ring = [];
    for (let i = 0; i < 6; i += 1) {
      const a = i * Math.PI / 3;
      ring.push([Math.cos(a) * .48, 0, Math.sin(a) * .48]);
    }
    const cols = [[.28,1,.94],[.22,.78,1],[.55,.93,1],[.3,.68,.95],[.68,1,.9],[.36,.86,.98]];
    for (let i = 0; i < 6; i += 1) {
      const next = (i + 1) % 6;
      out.push(...top,...cols[i],...ring[i],...cols[i],...ring[next],...cols[i]);
      out.push(...bottom,...[.18,.45,.85],...ring[next],...[.24,.65,.95],...ring[i],...[.3,.8,1]);
    }
    return new Float32Array(out);
  }

  function createPortal() {
    const out = [];
    const steps = 24;
    for (let i = 0; i < steps; i += 1) {
      const a = i / steps * Math.PI * 2;
      const b = (i + 1) / steps * Math.PI * 2;
      const outerA = [Math.cos(a) * .58, Math.sin(a) * .78, 0];
      const outerB = [Math.cos(b) * .58, Math.sin(b) * .78, 0];
      const innerA = [Math.cos(a) * .4, Math.sin(a) * .6, 0];
      const innerB = [Math.cos(b) * .4, Math.sin(b) * .6, 0];
      const colorA = [.98, .67, .34], colorB = [.74, .36, .96];
      out.push(...outerA,...colorA,...innerA,...colorB,...innerB,...colorB);
      out.push(...outerA,...colorA,...innerB,...colorB,...outerB,...colorA);
    }
    return new Float32Array(out);
  }

  function cacheMesh(name, vertices) {
    const meshBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    meshCache.set(name, { buffer: meshBuffer, vertexCount: vertices.length / 6 });
  }

  cacheMesh('cube', createCube());
  cacheMesh('pyramid', createPyramid());
  cacheMesh('crystal', createCrystal());
  cacheMesh('portal', createPortal());

  const state = { mode: 'menu', lane: 1, laneX: 0, jump: 0, jumpVelocity: 0, distance: 0, crystals: 0, speed: 11, spawnIn: 1.2, entities: [], time: 0, lastTime: 0, cameraX: 0, messageTimer: 0, swipeX: null };
  const lanes = [-2.15, 0, 2.15];
  let width = 1, height = 1, dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  window.addEventListener('resize', resize);
  resize();

  function addEntity(type, lane, z, variant = 0) {
    state.entities.push({ type, lane, x: lanes[lane], z, spin: Math.random() * Math.PI * 2, variant, active: true });
  }

  function spawnPattern() {
    const r = Math.random();
    const lane = Math.floor(Math.random() * 3);
    if (r < .43) {
      addEntity('obstacle', lane, -54, Math.random() < .5 ? 0 : 1);
      const safeLane = (lane + 1 + Math.floor(Math.random() * 2)) % 3;
      addEntity('crystal', safeLane, -54, 0);
      if (Math.random() < .38) addEntity('crystal', safeLane, -58, 1);
    } else if (r < .79) {
      addEntity('crystal', lane, -52);
      addEntity('crystal', lane, -56);
      addEntity('crystal', lane, -60);
    } else {
      addEntity('portal', lane, -56);
      addEntity('crystal', lane, -60);
    }
  }

  function resetGame() {
    state.mode = 'playing';
    state.lane = 1;
    state.laneX = 0;
    state.jump = 0;
    state.jumpVelocity = 0;
    state.distance = 0;
    state.crystals = 0;
    state.speed = 11;
    state.spawnIn = 1;
    state.entities = [];
    state.time = 0;
    state.lastTime = 0;
    state.cameraX = 0;
    state.messageTimer = 2.4;
    distanceEl.textContent = '0 m';
    crystalsEl.textContent = '0';
    messageEl.classList.add('visible');
    hud.classList.remove('hidden');
    overlay.classList.add('hidden');
    resultOverlay.classList.add('hidden');
  }

  function endGame() {
    if (state.mode !== 'playing') return;
    state.mode = 'ended';
    hud.classList.add('hidden');
    document.getElementById('final-distance').textContent = `${Math.floor(state.distance)} m`;
    document.getElementById('final-crystals').textContent = String(state.crystals);
    document.getElementById('result-title').textContent = state.distance > 450 ? 'El ciclo se abre' : 'Fin del viaje';
    document.getElementById('result-copy').textContent = state.distance > 450
      ? 'Has encontrado el ritmo del camino. El cosmos te espera de nuevo.'
      : 'El camino se pliega, pero una nueva travesía siempre comienza.';
    resultOverlay.classList.remove('hidden');
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      messageEl.textContent = 'VIAJE EN PAUSA';
      messageEl.classList.add('visible');
      pauseBtn.textContent = '▶';
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      state.lastTime = 0;
      messageEl.classList.remove('visible');
      pauseBtn.textContent = 'Ⅱ';
    }
  }

  function moveLane(direction) {
    if (state.mode !== 'playing') return;
    state.lane = Math.max(0, Math.min(2, state.lane + direction));
  }

  function jump() {
    if (state.mode === 'playing' && state.jump <= 0.02) state.jumpVelocity = 7.1;
  }

  startBtn.addEventListener('click', resetGame);
  restartBtn.addEventListener('click', resetGame);
  pauseBtn.addEventListener('click', togglePause);
  leftBtn.addEventListener('pointerdown', (event) => { event.preventDefault(); moveLane(-1); });
  rightBtn.addEventListener('pointerdown', (event) => { event.preventDefault(); moveLane(1); });
  jumpBtn.addEventListener('pointerdown', (event) => { event.preventDefault(); jump(); });
  canvas.addEventListener('pointerdown', (event) => { state.swipeX = event.clientX; });
  canvas.addEventListener('pointerup', (event) => {
    if (state.swipeX === null) return;
    const delta = event.clientX - state.swipeX;
    if (Math.abs(delta) > 28) moveLane(delta < 0 ? -1 : 1);
    state.swipeX = null;
  });
  canvas.addEventListener('pointercancel', () => { state.swipeX = null; });
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'a') moveLane(-1);
    if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'd') moveLane(1);
    if (event.key === ' ' || event.key === 'ArrowUp' || event.key.toLowerCase() === 'w') { event.preventDefault(); jump(); }
    if (event.key.toLowerCase() === 'p' || event.key === 'Escape') togglePause();
    if (state.mode === 'menu' && event.key === 'Enter') resetGame();
  });

  function drawMesh(meshName, x, y, z, sx, sy, sz, ry = 0, rx = 0, glow = 1, viewProjection) {
    const mesh = meshCache.get(meshName);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.enableVertexAttribArray(colorLoc);
    gl.vertexAttribPointer(positionLoc, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 24, 12);
    const model = mat4.model(x, y, z, sx, sy, sz, ry, rx);
    gl.uniformMatrix4fv(mvpLoc, false, mat4.multiply(viewProjection, model));
    gl.uniform1f(glowLoc, glow);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
  }

  function render(dt) {
    const phase = state.time;
    const laneTarget = state.mode === 'menu' ? Math.sin(phase * .38) * .25 : lanes[state.lane];
    state.laneX += (laneTarget - state.laneX) * Math.min(1, dt * 8);
    state.cameraX += ((state.mode === 'menu' ? 0 : state.laneX * .14) - state.cameraX) * Math.min(1, dt * 2.5);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(.025 + Math.sin(phase * .25) * .012, .018, .075 + Math.sin(phase * .19) * .018, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const projection = mat4.perspective(Math.PI / 3.35, canvas.width / canvas.height, .1, 105);
    const view = mat4.lookAt([state.cameraX, 4.4, 8.8], [state.cameraX * .2, 1.0, -8], [0, 1, 0]);
    const vp = mat4.multiply(projection, view);

    // Starfield and faraway colored monoliths.
    for (let i = 0; i < 28; i += 1) {
      const z = -((i * 13 + phase * 2.4) % 90) - 8;
      const x = Math.sin(i * 91.7) * 18;
      const y = 5 + (i % 5) * 1.55;
      const colorPulse = .72 + Math.sin(phase * 1.7 + i) * .24;
      drawMesh('cube', x, y, z, .1 + (i % 3) * .025, .1 + (i % 2) * .03, .1, phase * .15, 0, colorPulse, vp);
    }

    // Infinite-looking three-lane path.
    const shift = state.distance % 8;
    for (let i = 0; i < 13; i += 1) {
      const z = 4 - i * 8 + shift;
      drawMesh('cube', 0, -.31, z, 7.8, .4, 8.05, 0, 0, i % 2 ? .72 : .82, vp);
      drawMesh('cube', -3.95, -.03, z, .1, .06, 7.9, 0, 0, .75, vp);
      drawMesh('cube', 3.95, -.03, z, .1, .06, 7.9, 0, 0, .75, vp);
      if (i % 2 === 0) {
        for (const divider of [-1.08, 1.08]) drawMesh('cube', divider, -.085, z, .025, .025, 3.5, 0, 0, .55, vp);
      }
      // Small crystals along the road edges.
      if (i % 3 === 0) {
        drawMesh('crystal', -4.65, .48, z - 2, .24, .55, .24, phase + i, .2, .9, vp);
        drawMesh('crystal', 4.65, .6, z - 5, .2, .46, .2, -phase + i, -.2, .85, vp);
      }
    }

    // Distant arch gives the track a clear horizon.
    drawMesh('cube', -4.4, 1.4, -48, .28, 3.1, .32, 0, 0, .72, vp);
    drawMesh('cube', 4.4, 1.4, -48, .28, 3.1, .32, 0, 0, .72, vp);
    drawMesh('cube', 0, 3.0, -48, 4.6, .24, .32, 0, 0, .8, vp);

    for (const entity of state.entities) {
      if (!entity.active) continue;
      if (entity.type === 'obstacle') {
        const scale = entity.variant ? 1.3 : 1;
        drawMesh(entity.variant ? 'pyramid' : 'cube', entity.x, .56 * scale, entity.z, 1.18 * scale, 1.12 * scale, .9 * scale, entity.spin * .12, 0, 1.05, vp);
        drawMesh('cube', entity.x, .05, entity.z, 1.55 * scale, .08, 1.15 * scale, 0, 0, .48, vp);
      } else if (entity.type === 'crystal') {
        const bob = Math.sin(phase * 4 + entity.spin) * .12;
        drawMesh('crystal', entity.x, 1.02 + bob, entity.z, .5, .82, .5, phase * 1.4 + entity.spin, .12, 1.38, vp);
      } else {
        drawMesh('portal', entity.x, 1.45, entity.z, 2.05, 2.5, .32, phase * .22, 0, 1.2, vp);
        drawMesh('cube', entity.x, .04, entity.z, 2.6, .1, .52, 0, 0, .75, vp);
      }
    }

    // Procedural low-poly sorcerer: robe, face, hat, brim and staff.
    const playerY = .62 + state.jump + (state.mode === 'menu' ? Math.sin(phase * 2) * .07 : 0);
    const bob = state.mode === 'playing' ? Math.abs(Math.sin(phase * 12)) * .035 : 0;
    drawMesh('pyramid', state.laneX, playerY + bob, 1.1, .82, 1.08, .72, 0, 0, 1.05, vp);
    drawMesh('cube', state.laneX, playerY + .97 + bob, 1.12, .48, .46, .44, 0, 0, 1.15, vp);
    drawMesh('pyramid', state.laneX, playerY + 1.42 + bob, 1.12, .8, .72, .78, 0, 0, 1.18, vp);
    drawMesh('cube', state.laneX, playerY + 1.07 + bob, .89, .92, .12, .92, 0, 0, .88, vp);
    drawMesh('cube', state.laneX + .57, playerY + .12 + bob, 1.05, .09, 1.5, .09, -.12, .04, .86, vp);
    drawMesh('crystal', state.laneX + .57, playerY + .94 + bob, 1.05, .18, .3, .18, phase * 2, 0, 1.5, vp);
  }

  function update(dt) {
    state.time += dt;
    if (state.mode === 'playing') {
      state.distance += state.speed * dt;
      state.speed = Math.min(19, 11 + state.distance * .004);
      state.spawnIn -= dt;
      if (state.spawnIn <= 0) {
        spawnPattern();
        state.spawnIn = Math.max(.88, 1.3 - state.distance * .00045) + Math.random() * .22;
      }
      state.jump = Math.max(0, state.jump + state.jumpVelocity * dt);
      if (state.jump > 0 || state.jumpVelocity > 0) {
        state.jumpVelocity -= 18 * dt;
        if (state.jump <= 0 && state.jumpVelocity < 0) { state.jump = 0; state.jumpVelocity = 0; }
      }
      for (const entity of state.entities) {
        if (!entity.active) continue;
        entity.z += state.speed * dt;
        entity.spin += dt * (entity.type === 'crystal' ? 1.7 : .7);
        if (entity.z > -.2 && entity.z < 2.2 && entity.lane === state.lane) {
          if (entity.type === 'crystal' || entity.type === 'portal') {
            entity.active = false;
            state.crystals += entity.type === 'portal' ? 3 : 1;
            crystalsEl.textContent = String(state.crystals);
            if (state.crystals % 5 === 0) {
              messageEl.textContent = 'EL CAMINO TE RECUERDA';
              messageEl.classList.add('visible');
              state.messageTimer = 1.6;
            }
          } else if (state.jump < .72) {
            endGame();
          } else {
            entity.active = false;
          }
        }
        if (entity.z > 4) entity.active = false;
      }
      state.entities = state.entities.filter((entity) => entity.active);
      distanceEl.textContent = `${Math.floor(state.distance)} m`;
      if (state.messageTimer > 0) {
        state.messageTimer -= dt;
        if (state.messageTimer <= 0 && state.mode === 'playing') messageEl.classList.remove('visible');
      }
    }
    render(dt);
  }

  function frame(now) {
    if (!state.lastTime) state.lastTime = now;
    const dt = Math.min(.04, Math.max(0, (now - state.lastTime) / 1000));
    state.lastTime = now;
    update(dt);
    requestAnimationFrame(frame);
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  requestAnimationFrame(frame);
})();