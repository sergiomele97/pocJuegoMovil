'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('./game-logic.js');

test('joystick advances relative to camera direction and respects world limits', () => {
  const start = { x: 0, z: 0, yaw: 0 };
  const forward = logic.movePlayer(start, 0, 1, 0, 1, 4.4);
  assert.ok(forward.z < 0);
  assert.equal(forward.x, 0);

  const bounded = logic.movePlayer({ x: 17.9, z: 0, yaw: 0 }, 1, 0, 0, 1, 10);
  assert.equal(bounded.x, logic.WORLD_LIMIT);
});

test('movement normalizes diagonal input and turns character toward travel direction', () => {
  const diagonal = logic.movePlayer({ x: 0, z: 0, yaw: 0 }, 1, 1, 0, 1, 4);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 4) < 1e-9);
  assert.ok(diagonal.yaw > Math.PI / 2 && diagonal.yaw < Math.PI);
});

test('player is pushed out of an obstacle instead of passing through it', () => {
  const resolved = logic.resolveObstacleCollisions(
    { x: 0.1, z: 0, yaw: 1 },
    [{ x: 0, z: 0, radius: 0.8 }],
    0.4
  );
  assert.ok(Math.hypot(resolved.x, resolved.z) >= 1.2 - 1e-9);
  assert.equal(resolved.yaw, 1);
});

test('collects only nearby crystals and preserves distant items', () => {
  const result = logic.collectNearby(
    { x: 0, z: 0 },
    [{ x: 0.5, z: 0 }, { x: 4, z: 2 }]
  );
  assert.equal(result.collected, 1);
  assert.deepEqual(result.remaining, [{ x: 4, z: 2 }]);
});

test('third-person camera stays behind its target and clamps pitch', () => {
  const player = { x: 3, z: -2 };
  const pose = logic.getCameraPose(player, 0, 8, 6);
  assert.deepEqual(pose.target, [3, 1.05, -2]);
  assert.ok(pose.eye[2] > player.z);
  assert.ok(pose.eye[1] <= 1.05 + Math.sin(0.9) * 6 + 1e-9);
});

test('camera-relative movement follows the rotated camera heading', () => {
  const turned = logic.movePlayer({ x: 0, z: 0, yaw: 0 }, 0, 1, Math.PI / 2, 1, 4);
  assert.ok(turned.x < 0);
  assert.ok(Math.abs(turned.z) < 1e-9);
});