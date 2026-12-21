(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const hud = document.getElementById('hud');
  const menu = document.getElementById('menu');
  const pauseOverlay = document.getElementById('pause-overlay');
  const winOverlay = document.getElementById('win-overlay');
  const warning = document.getElementById('webgl-warning');
  const objectiveCount = document.getElementById('objective-count');
  const toast = document.getElementById('toast');
  const joy = document.getElementById('joystick');
  const knob = document.getElementById('joy-knob');
  const startBtn = document.getElementById('start-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const againBtn = document.getElementById('again-btn');
  const logic = window.ExplorationLogic;

  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power' })
    || canvas.getContext('experimental-webgl');
  if (!gl || !logic) {
    warning.textContent = !gl ? 'Este navegador no ha podido iniciar WebGL.' : 'No se pudo cargar la lógica del juego.';
    warning.classList.remove('hidden');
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
  const cloudVertexSource = `
    attribute vec3 aPosition;
    attribute vec3 aColor;
    attribute vec3 aCenter;
    attribute vec4 aOrientation;
    attribute vec3 aSpinAxis;
    attribute vec4 aMotion;
    uniform mat4 uMvp;
    uniform float uTime;
    varying vec3 vColor;
    vec3 rotateByQuaternion(vec3 point, vec4 rotation) {
      return point + 2.0 * cross(rotation.xyz, cross(rotation.xyz, point) + rotation.w * point);
    }
    vec3 rotateAroundAxis(vec3 point, vec3 axis, float angle) {
      float s = sin(angle);
      float c = cos(angle);
      return point * c + cross(axis, point) * s + axis * dot(axis, point) * (1.0 - c);
    }
    void main() {
      float spinAngle = uTime * aMotion.x + aMotion.y;
      vec3 localPosition = rotateByQuaternion(aPosition, aOrientation);
      localPosition = rotateAroundAxis(localPosition, aSpinAxis, spinAngle);
      float driftPhase = uTime * aMotion.w + aMotion.y;
      vec3 drift = vec3(
        sin(driftPhase) * aMotion.z,
        cos(driftPhase * 1.31) * aMotion.z,
        sin(driftPhase * 0.77 + 1.4) * aMotion.z
      );
      gl_Position = uMvp * vec4(aCenter + drift + localPosition, 1.0);
      vColor = aColor;
    }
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

  const cloudProgram = gl.createProgram();
  gl.attachShader(cloudProgram, compileShader(gl.VERTEX_SHADER, cloudVertexSource));
  gl.attachShader(cloudProgram, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(cloudProgram);
  if (!gl.getProgramParameter(cloudProgram, gl.LINK_STATUS)) {
    warning.textContent = 'No se pudo preparar la nube 3D del hechicero.';
    warning.classList.remove('hidden');
    return;
  }

  const positionLoc = gl.getAttribLocation(program, 'aPosition');
  const colorLoc = gl.getAttribLocation(program, 'aColor');
  const mvpLoc = gl.getUniformLocation(program, 'uMvp');
  const glowLoc = gl.getUniformLocation(program, 'uGlow');
  const cloudPositionLoc = gl.getAttribLocation(cloudProgram, 'aPosition');
  const cloudColorLoc = gl.getAttribLocation(cloudProgram, 'aColor');
  const cloudMvpLoc = gl.getUniformLocation(cloudProgram, 'uMvp');
  const cloudGlowLoc = gl.getUniformLocation(cloudProgram, 'uGlow');
  const cloudTimeLoc = gl.getUniformLocation(cloudProgram, 'uTime');
  const cloudCenterLoc = gl.getAttribLocation(cloudProgram, 'aCenter');
  const cloudOrientationLoc = gl.getAttribLocation(cloudProgram, 'aOrientation');
  const cloudSpinAxisLoc = gl.getAttribLocation(cloudProgram, 'aSpinAxis');
  const cloudMotionLoc = gl.getAttribLocation(cloudProgram, 'aMotion');
  const meshCache = new Map();

  const mat4 = {
    multiply(a, b) {
      const out = new Float32Array(16);
      for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
        out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return out;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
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
    model(x, y, z, sx, sy, sz, yaw = 0, pitch = 0) {
      const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      return new Float32Array([c * sx, 0, -s * sx, 0, s * sp * sy, cp * sy, c * sp * sy, 0, s * cp * sz, -sp * sz, c * cp * sz, 0, x, y, z, 1]);
    },
  };

  function pushFace(out, vertices, color) {
    for (const index of [0, 1, 2, 0, 2, 3]) out.push(...vertices[index], ...color);
  }

  function cubeMesh() {
    const out = [];
    const faces = [
      [[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]],[.46,.4,.72]],
      [[[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]],[.28,.27,.53]],
      [[[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]],[.72,.67,.88]],
      [[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]],[.25,.23,.42]],
      [[[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]],[.52,.42,.73]],
      [[[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]],[.35,.31,.59]],
    ];
    faces.forEach(([vertices, color]) => pushFace(out, vertices, color));
    return new Float32Array(out);
  }

  function pyramidMesh() {
    const out = [], p = [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[0,.7,0]];
    const colors = [[.36,.28,.68],[.62,.34,.66],[.39,.43,.8],[.68,.5,.78]];
    for (let i = 0; i < 4; i += 1) out.push(...p[i],...colors[i],...p[(i + 1) % 4],...colors[i],...p[4],...colors[i]);
    pushFace(out, [p[3],p[2],p[1],p[0]], [.22,.19,.39]);
    return new Float32Array(out);
  }

  function crystalMesh() {
    const out = [], top = [0,.8,0], bottom = [0,-.8,0], ring = [];
    for (let i = 0; i < 6; i += 1) { const a = i * Math.PI / 3; ring.push([Math.cos(a)*.48,0,Math.sin(a)*.48]); }
    const colors = [[.28,1,.94],[.2,.72,1],[.57,.91,1],[.34,.61,.95],[.66,1,.89],[.36,.85,1]];
    for (let i = 0; i < 6; i += 1) {
      const next = (i + 1) % 6;
      out.push(...top,...colors[i],...ring[i],...colors[i],...ring[next],...colors[i]);
      out.push(...bottom,...[.2,.46,.82],...ring[next],...[.26,.68,.96],...ring[i],...[.31,.83,1]);
    }
    return new Float32Array(out);
  }

  function createMesh(name, data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    meshCache.set(name, { buffer, count: data.length / 6 });
  }
  createMesh('cube', cubeMesh());
  createMesh('pyramid', pyramidMesh());
  createMesh('crystal', crystalMesh());

  const wizardCloudData = logic.createTetrahedronCloud(0x51a7c0de, 180);
  const wizardCloudBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, wizardCloudBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, wizardCloudData.vertices, gl.STATIC_DRAW);
  const wizardCloudCount = wizardCloudData.vertices.length / 6;
  const wizardCloudStrideBytes = wizardCloudData.strideFloats * Float32Array.BYTES_PER_ELEMENT;

  const state = {
    mode: 'menu', player: { x: 0, z: 4, yaw: 0 }, cameraYaw: 0, cameraPitch: .22,
    stick: { id: null, x: 0, y: 0 }, look: { id: null, x: 0, y: 0 }, keys: {},
    crystals: [], collected: 0, time: 0, lastTime: 0, toastTime: 3.2,
  };
  let dpr = 1;

  const obstacles = [];
  const decorations = [];
  for (let i = 0; i < 36; i += 1) {
    const x = Math.sin(i * 17.31) * 16;
    const z = Math.cos(i * 9.17) * 15;
    const nearStart = Math.hypot(x, z - 4) < 3.2;
    const nearSanctuary = Math.hypot(x, z + 14) < 3.7;
    if (nearStart || nearSanctuary) continue;
    const kind = i % 4 === 0 ? 'tree' : 'rock';
    const scale = .7 + (i % 5) * .12;
    decorations.push({ x, z, kind, scale, phase: i * 1.7 });
    obstacles.push({ x, z, radius: kind === 'tree' ? .56 * scale : .62 * scale });
  }

  function resetCrystals() {
    state.crystals = [
      {x:-6,z:5,active:true},{x:6,z:4,active:true},{x:-11,z:-3,active:true},{x:10,z:-2,active:true},
      {x:-7,z:-12,active:true},{x:7,z:-13,active:true},{x:-1.6,z:-8,active:true},{x:1.6,z:-15,active:true},
    ];
    state.collected = 0;
    objectiveCount.textContent = 'CRISTALES 0 / 8';
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.35);
    canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  window.addEventListener('resize', resize);
  resize();

  function showToast(text, seconds = 2.6) {
    toast.textContent = text;
    toast.classList.remove('dim');
    state.toastTime = seconds;
  }

  function startGame() {
    state.mode = 'playing';
    state.player = { x: 0, z: 4, yaw: 0 };
    state.cameraYaw = 0;
    state.cameraPitch = .22;
    state.time = 0;
    state.lastTime = 0;
    state.keys = {};
    state.stick.x = 0;
    state.stick.y = 0;
    knob.style.transform = 'translate(-50%, -50%)';
    resetCrystals();
    menu.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    winOverlay.classList.add('hidden');
    hud.classList.remove('hidden');
    showToast('Encuentra los cristales y llega al santuario', 4);
  }

  function pauseGame() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      pauseOverlay.classList.remove('hidden');
      state.stick.id = null;
      state.look.id = null;
      state.stick.x = 0; state.stick.y = 0;
      knob.style.transform = 'translate(-50%, -50%)';
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      state.lastTime = 0;
      pauseOverlay.classList.add('hidden');
    }
  }

  function finishGame() {
    if (state.mode !== 'playing') return;
    state.mode = 'won';
    hud.classList.add('hidden');
    winOverlay.classList.remove('hidden');
  }

  startBtn.addEventListener('click', startGame);
  againBtn.addEventListener('click', startGame);
  pauseBtn.addEventListener('click', pauseGame);
  resumeBtn.addEventListener('click', pauseGame);

  function setStick(clientX, clientY) {
    const rect = joy.getBoundingClientRect();
    const radius = rect.width * .38;
    let dx = clientX - (rect.left + rect.width / 2), dy = clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    if (length > radius) { dx = dx / length * radius; dy = dy / length * radius; }
    state.stick.x = dx / radius;
    state.stick.y = -dy / radius;
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  joy.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'playing') return;
    event.preventDefault();
    state.stick.id = event.pointerId;
    joy.setPointerCapture(event.pointerId);
    setStick(event.clientX, event.clientY);
  });
  joy.addEventListener('pointermove', (event) => {
    if (state.mode === 'playing' && event.pointerId === state.stick.id) setStick(event.clientX, event.clientY);
  });
  function releaseStick(event) {
    if (event.pointerId !== state.stick.id) return;
    state.stick.id = null; state.stick.x = 0; state.stick.y = 0;
    knob.style.transform = 'translate(-50%, -50%)';
  }
  joy.addEventListener('pointerup', releaseStick);
  joy.addEventListener('pointercancel', releaseStick);

  canvas.addEventListener('pointerdown', (event) => {
    if (state.mode !== 'playing' || event.clientX < window.innerWidth * .38) return;
    state.look.id = event.pointerId;
    state.look.x = event.clientX;
    state.look.y = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId !== state.look.id || state.mode !== 'playing') return;
    const dx = event.clientX - state.look.x, dy = event.clientY - state.look.y;
    state.look.x = event.clientX;
    state.look.y = event.clientY;
    state.cameraYaw -= dx * .008;
    state.cameraPitch = Math.max(-.08, Math.min(.62, state.cameraPitch + dy * .004));
  });
  function releaseLook(event) { if (event.pointerId === state.look.id) state.look.id = null; }
  canvas.addEventListener('pointerup', releaseLook);
  canvas.addEventListener('pointercancel', releaseLook);

  window.addEventListener('keydown', (event) => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(event.key)) event.preventDefault();
    state.keys[event.key.toLowerCase()] = true;
    if ((event.key.toLowerCase() === 'p' || event.key === 'Escape') && !event.repeat) pauseGame();
    if (state.mode === 'menu' && event.key === 'Enter') startGame();
  });
  window.addEventListener('keyup', (event) => { state.keys[event.key.toLowerCase()] = false; });

  function drawMesh(name, x, y, z, sx, sy, sz, yaw, pitch, glow, vp) {
    gl.useProgram(program);
    gl.disableVertexAttribArray(cloudCenterLoc);
    gl.disableVertexAttribArray(cloudOrientationLoc);
    gl.disableVertexAttribArray(cloudSpinAxisLoc);
    gl.disableVertexAttribArray(cloudMotionLoc);
    const mesh = meshCache.get(name);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.enableVertexAttribArray(colorLoc);
    gl.vertexAttribPointer(positionLoc, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(colorLoc, 3, gl.FLOAT, false, 24, 12);
    const model = mat4.model(x, y, z, sx, sy, sz, yaw, pitch);
    gl.uniformMatrix4fv(mvpLoc, false, mat4.multiply(vp, model));
    gl.uniform1f(glowLoc, glow);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function drawWizardCloud(x, y, z, yaw, pulse, vp) {
    gl.useProgram(cloudProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, wizardCloudBuffer);
    gl.enableVertexAttribArray(cloudPositionLoc);
    gl.enableVertexAttribArray(cloudColorLoc);
    gl.enableVertexAttribArray(cloudCenterLoc);
    gl.enableVertexAttribArray(cloudOrientationLoc);
    gl.enableVertexAttribArray(cloudSpinAxisLoc);
    gl.enableVertexAttribArray(cloudMotionLoc);
    gl.vertexAttribPointer(cloudPositionLoc, 3, gl.FLOAT, false, wizardCloudStrideBytes, 0);
    gl.vertexAttribPointer(cloudColorLoc, 3, gl.FLOAT, false, wizardCloudStrideBytes, 12);
    gl.vertexAttribPointer(cloudCenterLoc, 3, gl.FLOAT, false, wizardCloudStrideBytes, 24);
    gl.vertexAttribPointer(cloudOrientationLoc, 4, gl.FLOAT, false, wizardCloudStrideBytes, 36);
    gl.vertexAttribPointer(cloudSpinAxisLoc, 3, gl.FLOAT, false, wizardCloudStrideBytes, 52);
    gl.vertexAttribPointer(cloudMotionLoc, 4, gl.FLOAT, false, wizardCloudStrideBytes, 64);
    const model = mat4.model(x, y, z, 1.3 * pulse, 1.3 * pulse, 1.3 * pulse, yaw, 0);
    gl.uniformMatrix4fv(cloudMvpLoc, false, mat4.multiply(vp, model));
    gl.uniform1f(cloudTimeLoc, state.time);
    gl.uniform1f(cloudGlowLoc, 1.18 + Math.sin(state.time * 11) * 0.16);
    gl.drawArrays(gl.TRIANGLES, 0, wizardCloudCount);
  }

  function drawTree(item, vp, phase) {
    const s = item.scale, sway = Math.sin(phase + item.phase) * .035;
    drawMesh('cube', item.x, .78 * s, item.z, .23 * s, 1.55 * s, .23 * s, 0, 0, .66, vp);
    drawMesh('pyramid', item.x, 1.55 * s, item.z, 1.12 * s, 1.35 * s, 1.12 * s, sway, 0, .72, vp);
    drawMesh('pyramid', item.x, 2.15 * s, item.z, .78 * s, 1.18 * s, .78 * s, -sway, 0, .83, vp);
  }

  function render() {
    const player = state.player;
    const pose = logic.getCameraPose(player, state.cameraYaw, state.cameraPitch, 6.2, .92);
    const projection = mat4.perspective(Math.PI / 3.2, canvas.width / canvas.height, .1, 90);
    const view = mat4.lookAt(pose.eye, pose.target, [0, 1, 0]);
    const vp = mat4.multiply(projection, view);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(.035, .045, .12, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky lights and distant stars.
    for (let i = 0; i < 36; i += 1) {
      const x = Math.sin(i * 91.7) * 26, y = 5.5 + (i % 6) * 1.5, z = Math.cos(i * 31.4) * 25;
      drawMesh('crystal', x, y, z, .055, .09, .055, state.time * .1 + i, 0, .6 + .18 * Math.sin(state.time + i), vp);
    }

    // Island floor tiles and luminous perimeter.
    drawMesh('cube', 0, -.38, 0, 39, .65, 39, 0, 0, .76, vp);
    for (let x = -18; x <= 18; x += 6) for (let z = -18; z <= 18; z += 6) {
      drawMesh('cube', x, -.035, z, 5.92, .055, 5.92, 0, 0, ((x + z) / 6) % 2 === 0 ? .82 : .72, vp);
    }
    for (let i = -18; i <= 18; i += 3) {
      drawMesh('crystal', i, .18, -19, .16, .34, .16, state.time + i, 0, .76, vp);
      drawMesh('crystal', i, .18, 19, .16, .34, .16, -state.time + i, 0, .76, vp);
      drawMesh('crystal', -19, .18, i, .16, .34, .16, state.time + i, 0, .76, vp);
      drawMesh('crystal', 19, .18, i, .16, .34, .16, -state.time + i, 0, .76, vp);
    }

    // Decorative trees and rocks are also physical obstacles.
    for (const item of decorations) {
      if (item.kind === 'tree') drawTree(item, vp, state.time);
      else {
        drawMesh('pyramid', item.x, .36 * item.scale, item.z, 1.0 * item.scale, .72 * item.scale, .92 * item.scale, item.phase, .03, .73, vp);
        drawMesh('cube', item.x + .23, .22 * item.scale, item.z - .2, .48 * item.scale, .42 * item.scale, .54 * item.scale, -item.phase, .04, .68, vp);
      }
    }

    // Central sanctuary and closed gate; gate glows after all crystals are found.
    const gateGlow = state.collected === 8 ? 1.55 : .76;
    drawMesh('cube', 0, .45, -14, 5.1, .72, 4.8, 0, 0, .79, vp);
    drawMesh('cube', 0, 1.15, -14, 4.1, .65, 3.8, 0, 0, .9, vp);
    drawMesh('pyramid', 0, 2.05, -14, 3.8, 1.65, 3.5, state.time * .055, 0, 1.02, vp);
    drawMesh('cube', -1.05, 1.6, -11.85, .38, 2.8, .42, 0, 0, gateGlow, vp);
    drawMesh('cube', 1.05, 1.6, -11.85, .38, 2.8, .42, 0, 0, gateGlow, vp);
    drawMesh('cube', 0, 2.92, -11.85, 2.45, .38, .42, 0, 0, gateGlow, vp);
    drawMesh('crystal', 0, 1.55, -11.65, .44, .82, .44, state.time * .8, 0, gateGlow, vp);
    for (const side of [-1, 1]) {
      drawMesh('cube', side * 3.25, .92, -14, .45, 1.75, .48, 0, 0, .88, vp);
      drawMesh('pyramid', side * 3.25, 2.1, -14, .9, .75, .9, 0, 0, 1, vp);
    }

    for (const crystal of state.crystals) {
      if (!crystal.active) continue;
      const bob = Math.sin(state.time * 2.4 + crystal.x) * .13;
      drawMesh('crystal', crystal.x, .92 + bob, crystal.z, .62, .98, .62, state.time * .8 + crystal.z, .08, 1.38, vp);
      drawMesh('cube', crystal.x, .09, crystal.z, .95, .12, .95, 0, 0, .72, vp);
    }

    // Procedural wizard: a spherical swarm of independently tumbling tetrahedra.
    const p = player;
    const walk = Math.hypot(state.stick.x, state.stick.y) > .12 || Object.values(state.keys).some(Boolean);
    const bob = walk && state.mode === 'playing' ? Math.abs(Math.sin(state.time * 10)) * .045 : Math.sin(state.time * 1.7) * .035;
    const spinSpeed = walk ? 9.5 : 6.5;
    const spin = state.time * spinSpeed + p.yaw;
    const pulse = 1 + Math.sin(state.time * 5.5) * 0.055;
    drawWizardCloud(p.x, 1.65 + bob, p.z, spin, pulse, vp);
  }

  function update(dt) {
    state.time += dt;
    if (state.mode !== 'playing') return;

    let inputX = state.stick.x;
    let inputY = state.stick.y;
    if (state.keys.a || state.keys.arrowleft) inputX -= 1;
    if (state.keys.d || state.keys.arrowright) inputX += 1;
    if (state.keys.w || state.keys.arrowup) inputY += 1;
    if (state.keys.s || state.keys.arrowdown) inputY -= 1;
    const magnitude = Math.hypot(inputX, inputY);
    if (magnitude > 1) { inputX /= magnitude; inputY /= magnitude; }

    const moved = logic.movePlayer(state.player, inputX, inputY, state.cameraYaw, dt, 4.5);
    state.player = logic.resolveObstacleCollisions(moved, obstacles);

    const collection = logic.collectNearby(state.player, state.crystals, 1.15);
    if (collection.collected > 0) {
      state.crystals = collection.remaining;
      state.collected += collection.collected;
      objectiveCount.textContent = `CRISTALES ${state.collected} / 8`;
      showToast(state.collected === 8 ? 'El santuario ha despertado. ¡Encuéntralo!' : 'El cristal vibra con una luz antigua', 2.2);
    }

    if (state.collected === 8 && Math.hypot(state.player.x, state.player.z + 11.7) < 1.65) {
      state.player = { x: 0, z: -10.1, yaw: 0 };
      finishGame();
    }

    if (state.toastTime > 0) {
      state.toastTime -= dt;
      if (state.toastTime <= 0) toast.classList.add('dim');
    }
  }

  function frame(now) {
    if (!state.lastTime) state.lastTime = now;
    const dt = Math.min(.04, Math.max(0, (now - state.lastTime) / 1000));
    state.lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  requestAnimationFrame(frame);
})();