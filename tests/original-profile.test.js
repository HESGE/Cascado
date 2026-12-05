import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, rotate, upgradeGameGeometry } from '../src/engine.js';
import {
  GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, REFERENCE_GEOMETRY_VERSION, REFERENCE_FIVE_GEOMETRY_VERSION,
  ORIGINAL_PHOTO_DELTAS, ORIGINAL_PHOTO_START_ANGLES,
  WHEELS, wheelsFor, baseGeometryVersion, notchAngle, physicalAngleFor, inputGates,
  hasTwoEntrances, boardHeightFor, queuePosition, trayPosition,
} from '../src/geometry.js';
import { tokenTotal, queueLanes } from '../src/tokens.js';
import { GAME_SETS, getGameSet, gameSetIdForGeometry, isValidGameSet } from '../src/game-sets.js';
import {
  ORIGINAL_START_MODE, REFERENCE_START_ANGLES, configureStartingPosition,
  originalStartingAnglesFor, isValidStartingPosition,
} from '../src/starting-position.js';

const measuredDeltas = [81.92021572851814, 96.67990013182586, 102.73588833415207,
  20.662657893228484, 15.754248175651277];
const measuredStart = [355.9203293181162, 26.54528063203813, 114.11333232349148,
  7.363439413581347, 34.60477195170392];
const originalProfiles = [GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION];

test('the sole offered profile uses the signed photographic calibration and fixed original start', () => {
  assert.equal(GEOMETRY_VERSION, 'ddc-original-photos-v1');
  assert.deepEqual(GAME_SETS, [{ id: 'reference', label: 'Original', geometryVersion: GEOMETRY_VERSION }]);
  assert.deepEqual(ORIGINAL_PHOTO_DELTAS, measuredDeltas);
  assert.deepEqual(ORIGINAL_PHOTO_START_ANGLES, measuredStart);
  assert.deepEqual(WHEELS.map(wheel => wheel.delta), measuredDeltas);
  assert.equal(getGameSet().geometryVersion, GEOMETRY_VERSION);
  for (const starter of [0, 1]) {
    const game = createGame(['A', 'B'], starter);
    assert.deepEqual(game.angles, measuredStart);
    assert.equal(game.active, starter);
    assert.equal(game.geometryVersion, GEOMETRY_VERSION);
    assert.equal(isValidGameSet(game), true);
    assert.equal(isValidStartingPosition(game), true);
    assert.equal(tokenTotal(game.geometryVersion), 10);
    assert.deepEqual(inputGates(game.geometryVersion), [210, 330]);
    assert.deepEqual(queueLanes(game.faces[0], game.geometryVersion), [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]]);
    assert.notEqual(game.angles, ORIGINAL_PHOTO_START_ANGLES);
  }
});

test('one loading lane and five pawns retain exactly the same photographic wheels and starting angles', () => {
  assert.equal(ORIGINAL_FIVE_GEOMETRY_VERSION, 'ddc-original-photos-five-v1');
  assert.equal(baseGeometryVersion(ORIGINAL_FIVE_GEOMETRY_VERSION), GEOMETRY_VERSION);
  assert.equal(wheelsFor(ORIGINAL_FIVE_GEOMETRY_VERSION), WHEELS);
  assert.deepEqual(getGameSet('reference', 5), {
    id: 'reference', label: 'Original', geometryVersion: ORIGINAL_FIVE_GEOMETRY_VERSION,
  });
  assert.equal(hasTwoEntrances(ORIGINAL_FIVE_GEOMETRY_VERSION), false);
  assert.equal(boardHeightFor(ORIGINAL_FIVE_GEOMETRY_VERSION), 510);
  assert.deepEqual(inputGates(ORIGINAL_FIVE_GEOMETRY_VERSION), [270]);
  for (const starter of [0, 1]) {
    const game = createGame(['A', 'B'], starter, ORIGINAL_FIVE_GEOMETRY_VERSION);
    assert.deepEqual(game.angles, measuredStart);
    assert.equal(game.active, starter);
    assert.equal(isValidGameSet(game), true);
    assert.equal(isValidStartingPosition(game), true);
    assert.equal(tokenTotal(game.geometryVersion), 5);
    for (const face of [0, 1]) {
      assert.deepEqual(queueLanes(game.faces[face], game.geometryVersion), [[1, 2, 3, 4, 5]]);
      for (let index = 0; index < 5; index++) {
        assert.deepEqual(queuePosition(index, 0, game.geometryVersion), queuePosition(index, 0, REFERENCE_FIVE_GEOMETRY_VERSION));
        assert.deepEqual(trayPosition(face, index, game.geometryVersion), trayPosition(face, index, REFERENCE_FIVE_GEOMETRY_VERSION));
      }
      for (let wheel = 1; wheel <= WHEELS.length; wheel++) for (let notch = 0; notch < WHEELS[wheel - 1].notches; notch++) {
        assert.equal(notchAngle(face, wheel, notch, game.angles[wheel - 1], game.geometryVersion),
          notchAngle(face, wheel, notch, measuredStart[wheel - 1], GEOMETRY_VERSION));
      }
    }
  }
});

test('photographic hole angles use the face-reflection sign convention without reducing the offset incorrectly', () => {
  const face0 = [40.92032931811622, 56.54528063203813, 159.11333232349148,
    7.363439413581347, 34.60477195170392];
  const normalize = angle => (angle % 360 + 360) % 360;
  for (let index = 0; index < WHEELS.length; index++) {
    const angleA = notchAngle(0, index + 1, 0, measuredStart[index]);
    const angleB = notchAngle(1, index + 1, 0, measuredStart[index]);
    assert.ok(Math.abs(angleA - face0[index]) < 1e-9);
    assert.ok(Math.abs(angleB - normalize(180 - face0[index] - measuredDeltas[index])) < 1e-9);
  }
});

test('classic and named starting requests keep the same photographic pose for both starters, any seed and any round', () => {
  for (const version of originalProfiles) for (const mode of ['classic', ORIGINAL_START_MODE]) for (const starter of [0, 1]) {
    for (const [seed, round] of [[0, 1], [42, 2], [0xffffffff, 1000]]) {
      const game = configureStartingPosition(createGame(['A', 'B'], starter, version), { mode, seed }, round);
      assert.deepEqual(game.angles, measuredStart);
      assert.deepEqual(game.startingAngles, measuredStart);
      assert.notEqual(game.angles, game.startingAngles);
      assert.equal(game.startConfig.mode, ORIGINAL_START_MODE);
      assert.equal(isValidStartingPosition(game, round), true);
    }
  }
  for (const version of originalProfiles) for (const mode of ['varied', 'miroir-50']) {
    const game = createGame(['A', 'B'], 0, version);
    const before = structuredClone(game);
    assert.throws(() => configureStartingPosition(game, { mode, seed: 42 }), /uniquement le départ/);
    assert.deepEqual(game, before);
  }
});

test('an ongoing photographic game retains its saved angles and cannot be realigned', () => {
  for (const version of originalProfiles) {
    const game = configureStartingPosition(createGame(['A', 'B'], 0, version), { mode: ORIGINAL_START_MODE });
    rotate(game, 3, 17);
    const saved = JSON.parse(JSON.stringify(game));
    const before = structuredClone(saved);
    assert.equal(isValidStartingPosition(saved), true);
    assert.equal(upgradeGameGeometry(saved), false);
    assert.throws(() => configureStartingPosition(saved), TypeError);
    assert.deepEqual(saved, before);
    saved.startingAngles[2] += .1;
    assert.equal(isValidStartingPosition(saved), false);
  }
});

test('the central inlet loads one pawn and the fifth ordered exit wins immediately on either photographic face', () => {
  for (const owner of [0, 1]) {
    const game = createGame(['A', 'B'], owner, ORIGINAL_FIVE_GEOMETRY_VERSION);
    game.angles[0] = physicalAngleFor(owner, 1, 0, 270, game.geometryVersion);
    assert.equal(rotate(game, 1, .001), true);
    assert.equal(game.faces[owner].slots[0][0], 1);
    assert.deepEqual(game.faces[owner].queue, [2, 3, 4, 5]);

    const last = createGame(['A', 'B'], owner, ORIGINAL_FIVE_GEOMETRY_VERSION);
    last.faces[owner].queue = [];
    last.faces[owner].exited = [1, 2, 3, 4];
    last.faces[owner].slots[4][0] = 5;
    last.angles[4] = physicalAngleFor(owner, 5, 0, 90, last.geometryVersion);
    assert.equal(rotate(last, 5, .001, { stopOnVerdict: true }), true);
    assert.equal(last.turn, 1);
    assert.equal(last.verdict?.reason, 'complete');
    assert.equal(last.verdict?.winner, owner);
    assert.deepEqual(last.faces[owner].exited, [1, 2, 3, 4, 5]);
  }
});

test('earlier Reference saves keep their earlier phases and starting pose under distinct version IDs', () => {
  assert.equal(REFERENCE_GEOMETRY_VERSION, 'ddc-v1.5');
  assert.deepEqual(wheelsFor(REFERENCE_GEOMETRY_VERSION).map(wheel => wheel.delta), [75, 90, 90, 20, 15]);
  assert.equal(baseGeometryVersion(REFERENCE_FIVE_GEOMETRY_VERSION), REFERENCE_GEOMETRY_VERSION);
  assert.equal(wheelsFor(REFERENCE_FIVE_GEOMETRY_VERSION), wheelsFor(REFERENCE_GEOMETRY_VERSION));
  for (const version of [REFERENCE_GEOMETRY_VERSION, REFERENCE_FIVE_GEOMETRY_VERSION]) {
    const game = createGame(['A', 'B'], 0, version);
    assert.deepEqual(game.angles, [0, 0, 0, 0, 0]);
    configureStartingPosition(game, { mode: ORIGINAL_START_MODE });
    assert.deepEqual(game.angles, [348, 22, 116, 8, 31]);
    assert.deepEqual(game.angles, REFERENCE_START_ANGLES);
    assert.deepEqual(originalStartingAnglesFor(version), REFERENCE_START_ANGLES);
    assert.equal(gameSetIdForGeometry(version), 'reference');
    assert.equal(isValidStartingPosition(JSON.parse(JSON.stringify(game))), true);
  }
});
