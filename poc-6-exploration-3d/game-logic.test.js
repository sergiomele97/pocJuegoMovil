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

test('procedural wizard cloud is made of closed tetrahedra with independent seeded motion', () => {
  const cloudA = logic.createTetrahedronCloud(12345, 96);
  const cloudB = logic.createTetrahedronCloud(12345, 96);
  const otherColor = logic.createTetrahedronCloud(67890, 96);

  assert.deepEqual(Array.from(cloudA.vertices), Array.from(cloudB.vertices));
  assert.equal(cloudA.tetrahedronCount, 96);
  assert.equal(cloudA.vertices.length, 96 * 4 * 3 * cloudA.strideFloats);
  assert.deepEqual(cloudA.color, cloudB.color);
  assert.notDeepEqual(cloudA.color, otherColor.color);
  assert.ok(cloudA.color.every((channel) => channel >= 0 && channel <= 1));

  const centers = [];
  const angularSpeeds = new Set();
  const phases = new Set();
  const stride = cloudA.strideFloats;
  for (let tetra = 0; tetra < cloudA.tetrahedronCount; tetra += 1) {
    const first = tetra * 12 * stride;
    const center = [cloudA.vertices[first + 6], cloudA.vertices[first + 7], cloudA.vertices[first + 8]];
    centers.push(center);
    angularSpeeds.add(cloudA.vertices[first + 16]);
    phases.add(cloudA.vertices[first + 17]);

    for (let vertex = 0; vertex < 12; vertex += 1) {
      const offset = first + vertex * stride;
      for (let component = 0; component < stride; component += 1) assert.ok(Number.isFinite(cloudA.vertices[offset + component]));
      assert.ok(Math.abs(cloudA.vertices[offset + 3] - cloudA.color[0]) < 1e-6);
      assert.ok(Math.abs(cloudA.vertices[offset + 4] - cloudA.color[1]) < 1e-6);
      assert.ok(Math.abs(cloudA.vertices[offset + 5] - cloudA.color[2]) < 1e-6);
      assert.deepEqual(
        Array.from(cloudA.vertices.slice(offset + 6, offset + 20)),
        Array.from(cloudA.vertices.slice(first + 6, first + 20)),
        'all vertices of a tetrahedron share its center and animation parameters'
      );
    }

    for (let face = 0; face < 4; face += 1) {
      const faceOffset = first + face * 3 * stride;
      const points = [0, 1, 2].map((vertex) => {
        const offset = faceOffset + vertex * stride;
        return [cloudA.vertices[offset], cloudA.vertices[offset + 1], cloudA.vertices[offset + 2]];
      });
      const ab = points[1].map((value, i) => value - points[0][i]);
      const ac = points[2].map((value, i) => value - points[0][i]);
      const area2 = Math.hypot(ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]);
      assert.ok(area2 > 1e-5, `tetrahedron ${tetra} face ${face} should have non-zero area`);
    }
  }

  assert.ok(angularSpeeds.size > 80, 'tetrahedra should have different spin speeds');
  assert.ok(phases.size > 80, 'tetrahedra should have different phases');
  const radii = centers.map(([x, y, z]) => Math.hypot(x, y, z));
  const meanRadius = radii.reduce((sum, radius) => sum + radius, 0) / radii.length;
  assert.ok(meanRadius > 0.48 && meanRadius < 0.82, 'tetrahedron centers should form a sphere-like volume');
  assert.ok(Math.max(...radii) < 1.15, 'tetrahedron centers should stay inside the spherical envelope');
});