import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PUBLIC_FILES, assertApprovedPublicPaths, assertPublicPackage } from '../scripts/public-safety.mjs';
import { createGame } from '../src/engine.js';

test('the public release contains only reviewed classic modules and media', async () => {
  assert.equal(await assertPublicPackage(fileURLToPath(new URL('..', import.meta.url))), true);
});

test('an unreviewed module, media folder or traversal cannot enter the public package', () => {
  assert.doesNotThrow(() => assertApprovedPublicPaths(PUBLIC_FILES));
  for (const path of ['src/experimental.js', 'assets/private/portrait.png', '../notes.txt', '.env']) {
    assert.throws(() => assertApprovedPublicPaths([...PUBLIC_FILES, path]), /non approuvées/);
  }
});

test('the public engine only creates classic games and rejects unsupported saved-mode requests', () => {
  assert.equal(Object.hasOwn(createGame(), 'gameMode'), false);
  assert.throws(() => createGame(['A', 'B'], 0, undefined, { gameMode: 'unsupported' }), /Mode de jeu inconnu/);
});
