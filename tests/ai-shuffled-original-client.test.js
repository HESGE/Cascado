import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_LEVELS, chooseAIMove } from '../src/ai.js';
import { createAIClient } from '../src/ai-client.js';
import { createGame, getView, rotate } from '../src/engine.js';
import { configureStartingTokens } from '../src/starting-tokens.js';
import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, OUTPUT_GATE, physicalAngleFor } from '../src/geometry.js';
import { tokenTotal } from '../src/tokens.js';

for (const geometryVersion of [ORIGINAL_FIVE_GEOMETRY_VERSION, GEOMETRY_VERSION]) {
  for (const face of [0, 1]) {
    test(`shuffled ${tokenTotal(geometryVersion)} pions, face ${face}: exits still require 1–5 and every AI takes the final legal win`, () => {
      const premature = configureStartingTokens(createGame(['A', 'B'], face, geometryVersion), 'shuffled', 42);
      premature.faces[face].queue = premature.faces[face].queue.filter(token => token !== 2);
      premature.faces[face].slots[4][0] = 2;
      premature.angles[4] = physicalAngleFor(face, 5, 0, OUTPUT_GATE - 25, geometryVersion);
      assert.equal(rotate(premature, 5, 25 * (face === 0 ? 1 : -1), { stopOnVerdict: true }), true);
      assert.equal(premature.verdict?.reason, 'order');
      assert.equal(premature.verdict?.winner, 1 - face);
      const final = configureStartingTokens(createGame(['A', 'B'], face, geometryVersion), 'shuffled', 42);
      final.faces[face].queue = [];
      final.faces[face].exited = Array.from({ length: tokenTotal(geometryVersion) }, (_, index) => index + 1)
        .filter(token => token !== 5);
      final.faces[face].slots[4][2] = 5;
      final.lastWheel = 5;
      final.angles[4] = physicalAngleFor(face, 5, 2, OUTPUT_GATE - 25, geometryVersion);
      for (const { id: level } of AI_LEVELS) {
        const game = structuredClone(final);
        const move = chooseAIMove(getView(game, face), level, { random: () => .99 });
        assert.equal(move.wheel, 5);
        assert.equal(rotate(game, 5, move.localDelta * (face === 0 ? 1 : -1), { stopOnVerdict: true }), true);
        assert.equal(game.verdict?.reason, 'complete');
        assert.equal(game.verdict?.winner, face);
      }
    });
  }
  for (const { id: level } of AI_LEVELS) {
    test(`shuffled ${tokenTotal(geometryVersion)} pions, ${level}: worker/fallback share only the own projection and keep ordered exits`, async () => {
      const game = configureStartingTokens(createGame(['A', 'B'], 1, geometryVersion), 'shuffled', 42);
      assert.deepEqual(game.faces[0].queue, game.faces[1].queue);
      assert.notEqual(game.faces[0].queue, game.faces[1].queue);
      const visible = getView(game, 1);
      const expected = chooseAIMove(visible, level, { random: () => 0 });
      for (const key of ['seed', 'tokenStart', 'opponent', 'faces', 'verdict']) {
        Object.defineProperty(visible, key, { enumerable: true, get() { throw new Error(`Private field read: ${key}`); } });
      }
      let worker;
      let fallbackView;
      class InspectWorker {
        constructor() { worker = this; }
        postMessage(message) { this.message = message; }
        terminate() {}
      }
      const client = createAIClient({
        WorkerClass: InspectWorker,
        fallback(view, selectedLevel, options) {
          fallbackView = view;
          assert.equal(selectedLevel, level);
          assert.deepEqual(options, {});
          return chooseAIMove(view, level, { random: () => 0 });
        },
      });
      const result = client.choose(visible, level, { seed: 777, opponent: { private: true }, recentPositions: ['private'] });
      const projection = structuredClone(worker.message.view);
      assert.equal(projection.tokenOrder, 'shuffled');
      assert.equal(projection.totalTokens, tokenTotal(geometryVersion));
      assert.equal(projection.queues.length, tokenTotal(geometryVersion) / 5);
      for (const key of ['seed', 'tokenStart', 'opponent', 'faces', 'verdict']) assert.equal(Object.hasOwn(projection, key), false);
      assert.equal(Object.hasOwn(worker.message, 'options'), false);
      assert.notEqual(worker.message.view.queue, visible.queue);
      worker.onerror({ preventDefault() {} });
      const move = await result;
      assert.deepEqual(move, expected);
      assert.deepEqual(fallbackView, projection);
      assert.ok(projection.allowedWheels.includes(move.wheel));
      assert.ok(Math.abs(move.localDelta) > 0 && Math.abs(move.localDelta) <= 360);
      assert.equal(rotate(game, move.wheel, -move.localDelta, { stopOnVerdict: true }), true);
      assert.equal(game.verdict, null, 'random starting queues must not relax the order required at the exit');
    });
  }
}
