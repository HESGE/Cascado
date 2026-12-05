import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_LEVELS, chooseAIMove } from '../src/ai.js';
import { createGame, getView, rotate } from '../src/engine.js';
import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, OUTPUT_GATE, physicalAngleFor, angularDistance, gates, notchAngle } from '../src/geometry.js';
import { tokenTotal } from '../src/tokens.js';

function apply(game, move) {
  const view = getView(game, game.active);
  assert.ok(move && view.allowedWheels.includes(move.wheel));
  assert.ok(Number.isFinite(move.localDelta) && Math.abs(move.localDelta) > 0 && Math.abs(move.localDelta) <= 360);
  assert.equal(rotate(game, move.wheel, move.localDelta * (game.active === 0 ? 1 : -1), { stopOnVerdict: true }), true);
}

for (const geometryVersion of [ORIGINAL_FIVE_GEOMETRY_VERSION, GEOMETRY_VERSION]) for (const face of [0, 1]) {
  const total = tokenTotal(geometryVersion);
  test(`original ${total} pions, face ${face}: every level takes a legal immediate win from its own last pion`, () => {
    const original = createGame(['A', 'B'], face, geometryVersion);
    const own = original.faces[face];
    own.queue = [];
    own.exited = Array.from({ length: total }, (_, index) => index + 1).filter(token => token !== 5);
    own.slots[4][2] = 5;
    original.angles[4] = physicalAngleFor(face, 5, 2, OUTPUT_GATE - 25, geometryVersion);
    original.lastWheel = 5;
    for (const { id } of AI_LEVELS) {
      const game = structuredClone(original);
      const move = chooseAIMove(getView(game, face), id, { random: () => 0.99 });
      assert.equal(move.wheel, 5, `${id}: the public last-pion exception is available`);
      apply(game, move);
      assert.equal(game.verdict?.winner, face);
      assert.equal(game.verdict?.reason, 'complete');
    }
  });

  test(`original ${total} pions, face ${face}: no level knowingly loses by order while a safe movement is available`, () => {
    const original = createGame(['A', 'B'], face, geometryVersion);
    original.faces[face].queue = original.faces[face].queue.filter(token => token !== 2);
    original.faces[face].slots[4][0] = 2;
    original.angles[4] = physicalAngleFor(face, 5, 0, OUTPUT_GATE - 25, geometryVersion);
    for (const { id } of AI_LEVELS) {
      const game = structuredClone(original);
      apply(game, chooseAIMove(getView(game, face), id, { random: () => 0.99 }));
      assert.equal(game.verdict, null, `${id}: a visible premature pion is retained`);
      assert.deepEqual(game.faces[face].exited, []);
      assert.ok(game.faces[face].slots[4].includes(2));
    }
  });

  test(`original ${total} pions, face ${face}: every level resumes only the real engaged wheel`, () => {
    const original = createGame(['A', 'B'], face, geometryVersion);
    assert.equal(rotate(original, 3, 1), true);
    for (const { id } of AI_LEVELS) {
      const game = structuredClone(original);
      const move = chooseAIMove(getView(game, face), id, { random: () => 0 });
      assert.equal(move.wheel, 3);
      apply(game, move);
    }
  });

  test(`original ${total} pions, face ${face}: every level respects the last-wheel prohibition beside its waiting pion`, () => {
    const original = createGame(['A', 'B'], face, geometryVersion);
    original.faces[face].queue = original.faces[face].queue.filter(token => token !== 1);
    original.faces[face].slots[1][0] = 1;
    original.lastWheel = 2;
    for (const { id } of AI_LEVELS) {
      const game = structuredClone(original);
      const move = chooseAIMove(getView(game, face), id, { random: () => .99 });
      assert.notEqual(move.wheel, 2, id);
      apply(game, move);
      assert.equal(game.verdict, null);
    }
  });
}

test('original geometry: sub-microdegree noise does not discard a complete rotation or change a decision', () => {
  const original = getView(createGame(['A', 'B'], 0, GEOMETRY_VERSION), 0);
  const perturbed = { ...original, angles: original.angles.map((angle, index) => angle + (index % 2 ? 1e-11 : -1e-11)) };
  for (const { id } of AI_LEVELS) {
    const first = chooseAIMove(original, id, { random: () => 0 });
    const second = chooseAIMove(perturbed, id, { random: () => 0 });
    assert.equal(first.wheel, second.wheel, id);
    assert.ok(Math.abs(first.localDelta - second.localDelta) < 1e-6, id);
    assert.ok(Math.abs(second.localDelta) <= 360, id);
    assert.ok(angularDistance(first.localDelta, second.localDelta) < 1e-6, id);
  }
});

test('original geometry: an unsupported level uses the same Normal planner', () => {
  const view = getView(createGame(), 0);
  assert.deepEqual(chooseAIMove(view, 'unknown'), chooseAIMove(view, 'normal'));
});

test('Expert retains a useful receiving opening instead of sacrificing it for a speculative longer plan', () => {
  // Turn 29 of the coupled original-start regression: pion 8 waits upstream,
  // while pion 1 is on another seat of wheel 2. The unguarded extra candidate
  // turned 34.71° toward an unprepared receiver and abandoned this entry seat.
  const game = createGame(['A', 'B'], 0, GEOMETRY_VERSION);
  const angles = [248.0797842714819, 228.52026375426942, 104.14579549410303,
    154.53750599286684, 68.14579549410303];
  game.angles = angles.map((angle, index) => physicalAngleFor(0, index + 1, 0, angle, GEOMETRY_VERSION));
  game.lastWheel = 1;
  game.faces[0] = {
    queue: [2, 3, 4, 5, 9, 10], exited: [6, 7],
    slots: [[8], [null, null, 1], [null, null], [null, null, null, null], [null, null, null, null, null]],
  };
  const view = getView(game, 0);
  const expert = chooseAIMove(view, 'expert');
  assert.deepEqual(expert, chooseAIMove(view, 'hard'));
  assert.equal(expert.wheel, 2);
  apply(game, expert);
  const receivingGate = gates(0).find(gate => gate.from === 1 && gate.to === 2);
  assert.equal(game.faces[0].slots[1][0], null);
  assert.ok(angularDistance(notchAngle(0, 2, 0, game.angles[1], GEOMETRY_VERSION), receivingGate.targetAngle) < 1e-6);
  assert.equal(game.verdict, null);
});
