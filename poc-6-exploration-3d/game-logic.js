(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ExplorationLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WORLD_LIMIT = 18;
  const PLAYER_RADIUS = 0.42;
  const OBSTACLE_RADIUS = 0.8;

  function wrapAngle(angle) {
    const full = Math.PI * 2;
    return ((angle % full) + full) % full;
  }

  function approachAngle(current, target, amount) {
    let difference = ((target - current + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return wrapAngle(current + difference * Math.max(0, Math.min(1, amount)));
  }

  function movePlayer(player, inputX, inputY, cameraYaw, dt, speed = 4.4) {
    const magnitude = Math.hypot(inputX, inputY);
    if (magnitude < 0.06 || dt <= 0) return { ...player };

    const stickLength = Math.min(1, magnitude);
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);
    const dirX = (rightX * (inputX / magnitude) + forwardX * (inputY / magnitude));
    const dirZ = (rightZ * (inputX / magnitude) + forwardZ * (inputY / magnitude));
    const length = Math.hypot(dirX, dirZ) || 1;

    return {
      x: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, player.x + (dirX / length) * speed * stickLength * dt)),
      z: Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, player.z + (dirZ / length) * speed * stickLength * dt)),
      yaw: approachAngle(player.yaw, Math.atan2(dirX / length, dirZ / length), Math.min(1, dt * 12)),
    };
  }

  function resolveObstacleCollisions(player, obstacles, radius = PLAYER_RADIUS) {
    let { x, z } = player;
    for (const obstacle of obstacles) {
      const dx = x - obstacle.x;
      const dz = z - obstacle.z;
      const minDistance = radius + (obstacle.radius || OBSTACLE_RADIUS);
      const distance = Math.hypot(dx, dz);
      if (distance > 0 && distance < minDistance) {
        const push = minDistance - distance;
        x += (dx / distance) * push;
        z += (dz / distance) * push;
      } else if (distance === 0) {
        x += minDistance;
      }
    }
    return { ...player, x, z };
  }

  function collectNearby(player, items, radius = 1.05) {
    const remaining = [];
    let collected = 0;
    for (const item of items) {
      if (Math.hypot(player.x - item.x, player.z - item.z) <= radius) collected += 1;
      else remaining.push(item);
    }
    return { remaining, collected };
  }

  function getCameraPose(player, yaw, pitch, distance = 6, targetHeight = 1.05) {
    const safePitch = Math.max(-0.1, Math.min(0.9, pitch));
    const horizontal = Math.cos(safePitch) * distance;
    return {
      eye: [player.x + Math.sin(yaw) * horizontal, targetHeight + Math.sin(safePitch) * distance, player.z + Math.cos(yaw) * horizontal],
      target: [player.x, targetHeight, player.z],
    };
  }

  function createTetrahedronCloud(seed, tetrahedronCount = 128) {
    let state = seed >>> 0;
    if (state === 0) state = 0x6d2b79f5;
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };

    const hue = random();
    const saturation = 0.82 + random() * 0.16;
    const value = 0.78 + random() * 0.2;
    const sector = hue * 6;
    const chroma = value * saturation;
    const secondary = chroma * (1 - Math.abs((sector % 2) - 1));
    const match = value - chroma;
    let color;
    if (sector < 1) color = [chroma + match, secondary + match, match];
    else if (sector < 2) color = [secondary + match, chroma + match, match];
    else if (sector < 3) color = [match, chroma + match, secondary + match];
    else if (sector < 4) color = [match, secondary + match, chroma + match];
    else if (sector < 5) color = [secondary + match, match, chroma + match];
    else color = [chroma + match, match, secondary + match];

    const strideFloats = 20;
    const vertices = new Float32Array(tetrahedronCount * 12 * strideFloats);
    let offset = 0;
    const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
    const inverseRootThree = 1 / Math.sqrt(3);
    const unitPoints = [
      [1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1],
    ].map((point) => point.map((component) => component * inverseRootThree));

    for (let i = 0; i < tetrahedronCount; i += 1) {
      // Fibonacci sphere keeps the overall silhouette round and evenly filled.
      const sphereY = 1 - 2 * (i + 0.5) / tetrahedronCount;
      const sphereRadius = Math.sqrt(Math.max(0, 1 - sphereY * sphereY));
      const azimuth = i * Math.PI * (3 - Math.sqrt(5)) + (random() - 0.5) * 0.18;
      const radial = 0.58 + random() * 0.2;
      const center = [
        Math.cos(azimuth) * sphereRadius * radial,
        sphereY * radial,
        Math.sin(azimuth) * sphereRadius * radial,
      ];

      const orientationAxis = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
      const orientationLength = Math.hypot(...orientationAxis) || 1;
      const halfAngle = random() * Math.PI;
      const orientation = [
        orientationAxis[0] / orientationLength * Math.sin(halfAngle),
        orientationAxis[1] / orientationLength * Math.sin(halfAngle),
        orientationAxis[2] / orientationLength * Math.sin(halfAngle),
        Math.cos(halfAngle),
      ];
      const spinAxis = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
      const spinLength = Math.hypot(...spinAxis) || 1;
      for (let axis = 0; axis < 3; axis += 1) spinAxis[axis] /= spinLength;

      const size = 0.095 + random() * 0.065;
      const motion = [
        1.2 + random() * 7.2,
        random() * Math.PI * 2,
        0.035 + random() * 0.105,
        1.1 + random() * 3.8,
      ];

      for (const face of faces) {
        for (const pointIndex of face) {
          const point = unitPoints[pointIndex];
          vertices[offset++] = point[0] * size;
          vertices[offset++] = point[1] * size;
          vertices[offset++] = point[2] * size;
          vertices[offset++] = color[0];
          vertices[offset++] = color[1];
          vertices[offset++] = color[2];
          vertices[offset++] = center[0];
          vertices[offset++] = center[1];
          vertices[offset++] = center[2];
          vertices[offset++] = orientation[0];
          vertices[offset++] = orientation[1];
          vertices[offset++] = orientation[2];
          vertices[offset++] = orientation[3];
          vertices[offset++] = spinAxis[0];
          vertices[offset++] = spinAxis[1];
          vertices[offset++] = spinAxis[2];
          vertices[offset++] = motion[0];
          vertices[offset++] = motion[1];
          vertices[offset++] = motion[2];
          vertices[offset++] = motion[3];
        }
      }
    }

    return { vertices, color, tetrahedronCount, strideFloats };
  }

  return { WORLD_LIMIT, movePlayer, resolveObstacleCollisions, collectNearby, getCameraPose, approachAngle, createTetrahedronCloud };
});