import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_LEVELS, chooseAIMove } from '../src/ai.js';
import { createAIClient } from '../src/ai-client.js';
import { createGame, getView } from '../src/engine.js';
import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION } from '../src/geometry.js';
import { tokenTotal } from '../src/tokens.js';

function ownPosition(owner, geometryVersion) {
  const game = createGame(['A', 'B'], owner, geometryVersion);
  game.faces[owner].queue = game.faces[owner].queue.filter(token => token !== 1 && token !== 2);
  game.faces[owner].slots[1][0] = 2;
  game.faces[owner].slots[2][1] = 1;
  game.lastWheel = 4;
  return game;
}

function hideUnexpectedProperties(view) {
  const guarded = { ...view };
  for (const name of ['faces', 'opponent', 'verdict', 'events', 'starter', 'playsSecond', 'aiMemory']) {
    Object.defineProperty(guarded, name, {
      enumerable: true,
      get() { throw new Error(`Private property read: ${name}`); },
    });
  }
  return guarded;
}

for (const geometryVersion of [ORIGINAL_FIVE_GEOMETRY_VERSION, GEOMETRY_VERSION]) {
for (const owner of [0, 1]) {
  test(`original ${tokenTotal(geometryVersion)} pions, face ${owner}: all four decisions are invariant to real hidden pawns and private result metadata`, () => {
    const game = ownPosition(owner, geometryVersion);
    const hidden = structuredClone(game);
    const other = 1 - owner;
    // Another complete, conserved opposing position, including prior ordered exits.
    hidden.faces[other].queue = hidden.faces[other].queue.filter(token => ![1, 2, 3, 6, 7, 8].includes(token));
    hidden.faces[other].slots[1][0] = 2;
    hidden.faces[other].slots[3][2] = 3;
    hidden.faces[other].exited = [1];
    if (tokenTotal(geometryVersion) === 10) {
      hidden.faces[other].slots[2][1] = 7;
      hidden.faces[other].slots[4][4] = 8;
      hidden.faces[other].exited.push(6);
    }
    hidden.players[other].name = 'Private opposing name';
    hidden.starter = other;
    hidden.turn = 45;
    hidden.events = [{ private: true }];
    hidden.aiMemory = [[], ['Private opposing history']];
    hidden.verdict = { winner: other, reason: 'order', snapshot: { private: true } };
    const visible = getView(game, owner);
    const changed = getView(hidden, owner);
    assert.deepEqual(changed, visible);
    const before = JSON.stringify([game, hidden, visible, changed]);
    for (const { id } of AI_LEVELS) {
      const expected = chooseAIMove(visible, id, { random: () => .91 });
      assert.deepEqual(chooseAIMove(changed, id, { random: () => .91 }), expected, id);
      assert.deepEqual(chooseAIMove(hideUnexpectedProperties(changed), id, { random: () => .91 }), expected, id);
    }
    assert.equal(JSON.stringify([game, hidden, visible, changed]), before);
  });
}

test(`original ${tokenTotal(geometryVersion)} pions: worker and fallback receive the same copied own projection, with private extras and options excluded`, async () => {
  let worker;
  let fallbackView;
  let fallbackOptions;
  class InspectWorker {
    constructor() { worker = this; }
    postMessage(message) { this.message = message; }
    terminate() {}
  }
  const privateView = hideUnexpectedProperties(getView(ownPosition(1, geometryVersion), 1));
  const client = createAIClient({
    WorkerClass: InspectWorker,
    timeoutMs: 10000,
    fallback(view, level, options) {
      fallbackView = view;
      fallbackOptions = options;
      return { wheel: 2, localDelta: 6 };
    },
  });
  const result = client.choose(privateView, 'expert', {
    opponent: { private: true }, starter: 0, playsSecond: true,
    recentPositions: ['Private opposing history'],
  });
  const projection = structuredClone(worker.message.view);
  assert.deepEqual(Object.keys(worker.message).sort(), ['level', 'requestId', 'view']);
  assert.deepEqual(Object.keys(projection).sort(), [
    'allowedWheels', 'angles', 'engaged', 'exited', 'faceIndex', 'geometryVersion',
    'lastWheel', 'nextBySeries', 'queue', 'queues', 'slots', 'totalTokens',
  ]);
  assert.deepEqual(projection.queue, privateView.queue);
  assert.equal(projection.totalTokens, tokenTotal(geometryVersion));
  assert.equal(projection.queues.length, tokenTotal(geometryVersion) / 5);
  assert.notEqual(worker.message.view.queue, privateView.queue);
  assert.notEqual(worker.message.view.slots[1], privateView.slots[1]);
  worker.onerror({ preventDefault() {} });
  assert.deepEqual(await result, { wheel: 2, localDelta: 6 });
  assert.deepEqual(fallbackView, projection);
  assert.deepEqual(fallbackOptions, {});
});
}
