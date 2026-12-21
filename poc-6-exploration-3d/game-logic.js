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

  return { WORLD_LIMIT, movePlayer, resolveObstacleCollisions, collectNearby, getCameraPose, approachAngle };
});