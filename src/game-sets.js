import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, MIRROR_GEOMETRY_VERSION,
  MIRROR_FIVE_GEOMETRY_VERSION, SUPPORTED_GEOMETRY_VERSIONS, baseGeometryVersion } from './geometry.js';

export const REFERENCE_GAME_SET_ID = 'reference';
export const MIROIR50_GAME_SET_ID = 'miroir-50';
export const GAME_SETS = Object.freeze([
  Object.freeze({ id: REFERENCE_GAME_SET_ID, label: 'Original', geometryVersion: GEOMETRY_VERSION }),
]);
// Historical sets remain readable by simulation/replay code, but are no longer
// offered as choices when creating a match in the application.
const TEN_TOKEN_SETS = Object.freeze([
  ...GAME_SETS,
  Object.freeze({ id: MIROIR50_GAME_SET_ID, label: 'Miroir 50', geometryVersion: MIRROR_GEOMETRY_VERSION }),
]);
const FIVE_TOKEN_SETS = Object.freeze([
  Object.freeze({ id: REFERENCE_GAME_SET_ID, label: 'Original', geometryVersion: ORIGINAL_FIVE_GEOMETRY_VERSION }),
  Object.freeze({ id: MIROIR50_GAME_SET_ID, label: 'Miroir 50', geometryVersion: MIRROR_FIVE_GEOMETRY_VERSION }),
]);

export function normalizeGameSetId(value = REFERENCE_GAME_SET_ID) {
  return TEN_TOKEN_SETS.some(set => set.id === value) ? value : null;
}

export function getGameSet(id = REFERENCE_GAME_SET_ID, count = 10) {
  if (count !== 5 && count !== 10) throw new TypeError('Le nombre de pions doit être 5 ou 10.');
  const set = (count === 5 ? FIVE_TOKEN_SETS : TEN_TOKEN_SETS).find(candidate => candidate.id === id);
  if (!set) throw new TypeError('Set de jeu inconnu.');
  return set;
}
export const gameSetFor = getGameSet;

/** Historical profiles belong to Reference and keep their own stored mechanics. */
export function gameSetIdForGeometry(geometryVersion) {
  if (!SUPPORTED_GEOMETRY_VERSIONS.includes(geometryVersion)) throw new RangeError('Version de géométrie incompatible.');
  return baseGeometryVersion(geometryVersion) === MIRROR_GEOMETRY_VERSION ? MIROIR50_GAME_SET_ID : REFERENCE_GAME_SET_ID;
}

export function isValidGameSet(game) {
  if (!game || !SUPPORTED_GEOMETRY_VERSIONS.includes(game.geometryVersion)) return false;
  const expected = gameSetIdForGeometry(game.geometryVersion);
  return game.gameSetId === expected || (game.gameSetId === undefined && expected === REFERENCE_GAME_SET_ID);
}
