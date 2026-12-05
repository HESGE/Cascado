import { createGame, rotate, getView, allowedWheels } from './engine.js';
import { renderBoard, wheelCenter, seriesAppearance } from './board.js';
import { rulesPreviewMarkup, setupRulesPreview } from './rules-preview.js';
import { wheelRestrictionMessage } from './wheel-rule.js';
import { APP_PUBLIC_URL, APP_QR_ASSET, copyAppLink, shareAppLink } from './share.js';
import { animateBoard, cancelBoardMotion, boardMotionRemaining, retimeBoardMotion, finishBoardMotion } from './motion.js';
import { createSoundPlayer, SOUND_PREFERENCE_KEY, SOUND_VOLUME_KEY } from './sound.js';
import { createBackgroundMusic, normalizeMusicVolume, MUSIC_ENABLED_KEY, MUSIC_VOLUME_KEY, LAST_MUSIC_TRACK_KEY } from './background-music.js';
import { loadGame, saveGame, clearGame, loadStatistics, resetStatistics } from './storage.js';
import { newSession, recipientOf, transmit, closeDecidedTurn, acceptReveal, visibleTransfers, hasOpponentFall } from './flow.js';
import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, normalizeAngle } from './geometry.js';
import { MIN_PASSAGE_WIDTH } from './openings.js';
import { getGameSet, gameSetIdForGeometry } from './game-sets.js';
import { installViewportLock } from './viewport-lock.js';
import { getOpponentProgress } from './opponent-progress.js';
import { tokenTotal } from './tokens.js';
import { configureStartingTokens, tokenOrderMode, isValidStartingTokens } from './starting-tokens.js';
import { ROTATION_STEP, rotationDetentDelta } from './detents.js';
import { alignmentHint } from './alignment.js';
import { createWheelGesture, advanceWheelGesture } from './gesture.js';
import { wheelAtPoint } from './wheel-hit.js';
import { createRotationGuide, advanceRotationGuide, finishRotationGuide } from './rotation-guide.js';
import { createPassageFeedbackTracker, advancePassageFeedbackTracker } from './passage-feedback.js';
import { createAlignmentFeedback } from './feedback.js';
import { getResultSound } from './result-sound.js';
import { AI_LEVELS } from './ai.js';
import { createAIClient } from './ai-client.js';
import { rememberAIPosition } from './ai-memory.js';
import { playerSettings, isAIPlayer, singleHumanIndex, displayedFaceIndex, configurePlayers } from './players.js';
import { loadHumanRoster, hasStoredHumanRoster, mergeHumanNames, rememberHumanNames, removeHumanName, normalizeHumanName } from './player-roster.js';
import { createAIRotation, advanceAIRotation, completeAIRotation, AI_THINK_MS, AI_SELECT_MS, AI_TOKEN_DURATION_SCALE, AI_SETTLE_MS } from './ai-motion.js';
import { seriesOf, recordSeriesResult, createNextSeriesGame } from './series.js';
import { createSimulationClient } from './simulation-client.js';
import { configureStartingPosition, normalizeStartConfig, ORIGINAL_START_MODE, MIROIR50_START_MODE } from './starting-position.js';
import { AI_SPEEDS, normalizeAISpeed, aiSpeedProfile, createAIWait, advanceAIWait } from './ai-speed.js';

const app = document.querySelector('#app');
app.dataset.geometryVersion = GEOMETRY_VERSION;
app.dataset.rotationMode = 'wheel-drag-guided';
app.dataset.rotationGuide = 'own-face-passage-centers';
app.dataset.wheelGrab = 'expanded-16px';
app.dataset.passageMode = `overlap-${MIN_PASSAGE_WIDTH}`;
app.dataset.alignmentFeedback = 'overlap-halo-haptic-click';
app.dataset.trayMode = 'slope-one-low';
app.dataset.handoffMode = 'single-confirmation';
app.dataset.playerMode = 'human-or-ai';
app.dataset.aiMotion = 'progressive';
app.dataset.aiView = 'human-face';
app.dataset.playLayout = 'edge-to-edge';
app.dataset.viewportLock = 'stable-height-touch-origin';
app.dataset.opponentResults = 'collected-transparent';
installViewportLock();
const HOLD_DELAY = 250;
const REPEAT_INTERVAL = 100;
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const brand = '<div class="brand">CASCADO</div>';
let session = null;
let incompatibleSavedGame = false;
let mode = 'loading';
let selected = null;
let storageReady = false;
let statisticsRequest = 0;
let shareRequest = 0;
let statisticsReturn = 'home';
let statisticsData = null;
let saving = Promise.resolve();
let failed = false;
let armAt = Infinity;
let blockers = new Set();
let keyboardStage = null;
let pointerStage = null;
const contacts = new Set();
const keys = new Set();
let surfacePress = null;
let deferredInstall = null;
let cacheReady = false;
let updateAvailable = false;
let registration = null;
let persisted = true;
let saveRevision = 0;
let aiGeneration = 0;
let aiTimer = null;
let aiWake = null;
let aiDirtyGame = null;
let aiSpeed = 'normal';
let tokenCountPreference = 10;
try { const saved = localStorage.getItem('ddc-token-count'); if(['5','10'].includes(saved)) tokenCountPreference = Number(saved); } catch { /* Optional preference. */ }
let tokenOrderPreference = 'ordered';
try { const saved = localStorage.getItem('ddc-token-order'); if(['ordered','shuffled'].includes(saved)) tokenOrderPreference = saved; } catch { /* Optional preference. */ }
let humanRoster = loadHumanRoster();
try { aiSpeed = normalizeAISpeed(localStorage.getItem('ddc-ai-speed')); } catch { /* Optional preference. */ }
app.dataset.aiSpeed = aiSpeed;
const ai = createAIClient();
const simulator = createSimulationClient();
let soundEnabled = true;
let soundVolume;
let musicEnabled = true;
let musicVolume = normalizeMusicVolume();
let lastMusicTrack;
let soundTestRequest = 0;
let soundTestTimer = null;
let soundTestCancel = null;
try {
  soundEnabled = localStorage.getItem(SOUND_PREFERENCE_KEY) !== 'off';
  const savedSoundVolume = localStorage.getItem(SOUND_VOLUME_KEY);
  if(savedSoundVolume?.trim()) soundVolume = Number(savedSoundVolume);
  musicEnabled = localStorage.getItem(MUSIC_ENABLED_KEY) !== 'off';
  musicVolume = normalizeMusicVolume(localStorage.getItem(MUSIC_VOLUME_KEY));
  lastMusicTrack = localStorage.getItem(LAST_MUSIC_TRACK_KEY);
} catch { /* Optional preferences. */ }
const sound = createSoundPlayer({ enabled: soundEnabled, volume: soundVolume });
const music = createBackgroundMusic({
  enabled: musicEnabled, volume: musicVolume, lastTrack: lastMusicTrack,
  onTrackChange: filename => saveAudioPreference(LAST_MUSIC_TRACK_KEY, filename),
});
const alignmentFeedback = createAlignmentFeedback({
  allowed: () => mode === 'play' && !document.hidden,
  onArrival: () => sound.detent(),
  onChange: () => paintAlignmentFeedback(),
});

const landscape = () => matchMedia('(orientation: landscape)').matches && (matchMedia('(pointer: coarse)').matches || innerWidth < 950);
const player = () => session.game.players[recipientOf(session)];
const playerName = () => escape(player().name);
const symbol = value => value === 'diamond' || value === '◆' ? '◆' : '●';
const focusFirst = () => (app.querySelector('h1') ?? app.querySelector('button, input'))?.focus({preventScroll:true});
const aiDuel = () => session && [0, 1].every(index => isAIPlayer(session.game, index));
const headlessSeries = () => session?.game.simulationMode === 'headless' && Boolean(seriesOf(session.game));
const boardVisible = () => mode === 'play' || mode === 'ai-play';
const levelLabel = level => AI_LEVELS.find(item => item.id === level)?.label ?? 'Normal';
const hasAI = () => session && [0, 1].some(index => isAIPlayer(session.game, index));
const mixedGame = () => session && singleHumanIndex(session.game) !== null;
const displayedView = () => {
  const { game } = session;
  const view = getView(game, displayedFaceIndex(game));
  return view;
};
const speedSlot = (compact = false, pause = false) => `<div class="ai-speed-slot${compact ? ' is-compact' : ''}" data-ai-speed-slot data-speed-compact="${compact}" data-speed-pause="${pause}"></div>`;
const originalFormatLabel = count => count === 5 ? '5 pions · une glissière' : '10 pions · deux glissières';
const startingOrderLabel = order => order === 'shuffled' ? 'départ mélangé' : 'départ dans l’ordre';
const gameSetLabel = game => [GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION].includes(game.geometryVersion)
  ? `Positionnement original · ${originalFormatLabel(tokenTotal(game.geometryVersion))}`
  : getGameSet(gameSetIdForGeometry(game.geometryVersion)).label;
const setCaption = () => `<p class="game-set-caption muted" data-game-set-label>${escape(gameSetLabel(session.game))}</p>`;

// Keep the controls connected while Full replaces the observed face rapidly.
// A native select popup and the pause button survive every AI turn boundary.
const speedPanel = document.createElement('div');
speedPanel.id = 'ai-speed-panel';
speedPanel.hidden = true;
speedPanel.innerHTML = `<label><span>Vitesse IA</span><select name="ai-speed" aria-label="Vitesse des IA">${AI_SPEEDS.map(profile => `<option value="${profile.id}">${profile.label}</option>`).join('')}</select></label><button class="primary" type="button">Pause</button>`;
document.body.append(speedPanel);
const speedSelect = speedPanel.querySelector('select');
speedSelect.value = aiSpeed;
speedSelect.addEventListener('change', () => setAISpeed(speedSelect.value));
speedPanel.querySelector('button').addEventListener('click', () => interrupt());

function syncSpeedPanel() {
  const slot = app.querySelector('[data-ai-speed-slot]');
  if(!slot || !slot.getClientRects().length) {
    if(hasAI() && ['transition','revealing'].includes(mode)) return;
    speedPanel.hidden = true;
    return;
  }
  const rect = slot.getBoundingClientRect();
  const compact = slot.dataset.speedCompact === 'true';
  const pause = slot.dataset.speedPause === 'true';
  speedPanel.classList.toggle('is-compact', compact);
  speedPanel.querySelector('label > span').classList.toggle('sr-only', compact);
  const button = speedPanel.querySelector('button');
  button.hidden = !pause;
  button.setAttribute('aria-label',seriesOf(session?.game) ? 'Mettre la série en pause' : aiDuel() ? 'Mettre le duel en pause' : 'Mettre en pause');
  Object.assign(speedPanel.style,{left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`});
  speedPanel.hidden = false;
}

function setAISpeed(value) {
  const previous = aiSpeedProfile(aiSpeed);
  aiSpeed = normalizeAISpeed(value);
  const next = aiSpeedProfile(aiSpeed);
  app.dataset.aiSpeed = aiSpeed;
  speedSelect.value = aiSpeed;
  try { localStorage.setItem('ddc-ai-speed',aiSpeed); } catch { /* Optional preference. */ }
  if(mode === 'ai-play' || (mode === 'transition' && app.dataset.aiPhase === 'falling')) {
    const container = app.querySelector('.board-wrap');
    if(next.full) finishBoardMotion(container);
    else if(!previous.full) retimeBoardMotion(container,previous.rate / next.rate);
  }
  syncBackgroundMusic();
}

function syncBackgroundMusic() {
  const boardShown = app.firstElementChild?.classList.contains('play');
  const playing = mode === 'play' || (!aiSpeedProfile(aiSpeed).full && ['ai-play','transition','revealing'].includes(mode));
  music.setActive(Boolean(boardShown && playing && !document.hidden));
}

new MutationObserver(() => {
  syncSpeedPanel();
  syncBackgroundMusic();
}).observe(app,{childList:true});
window.addEventListener('resize',syncSpeedPanel);
window.addEventListener('scroll',syncSpeedPanel,{capture:true,passive:true});
window.visualViewport?.addEventListener('resize', () => {
  if(surfacePress?.kind === 'pointer') finishSurfacePress();
  syncSpeedPanel();
});
window.visualViewport?.addEventListener('scroll', syncSpeedPanel);

function stageReady() {
  return performance.now() >= armAt && !blockers.size && persisted && !failed;
}

function armStage() {
  armAt = performance.now() + 300;
  blockers = new Set([...contacts, ...keys]);
  keyboardStage = null;
  pointerStage = null;
}

function activationAllowed(event) {
  if (!stageReady()) return false;
  if (event.detail > 0 && pointerStage !== mode) return false;
  if (event.detail === 0 && keys.size && keyboardStage !== mode) return false;
  return true;
}

function persist(meta = {}) {
  if (!session || incompatibleSavedGame || failed) return saving;
  const snapshot = structuredClone(session);
  const revision = ++saveRevision;
  persisted = false;
  saving = saving.then(() => saveGame(snapshot, meta)).then(() => { if(revision===saveRevision)persisted = true; })
    .catch(error => { failStorage(error); });
  return saving;
}

function failStorage(error) {
  console.error('Sauvegarde indisponible', error?.name || 'Erreur');
  failed = true;
  stopMotion(false);
  mode = 'error';
  app.innerHTML = `<section class="screen error">${brand}<div class="avatar">!</div><h1>La partie est en sécurité sous le masque</h1><p>Le navigateur ne permet pas d’enregistrer la partie. Ferme les autres onglets du jeu, vérifie l’espace disponible puis réessaie.</p><p class="muted">La reprise du dernier mouvement ne peut pas être garantie.</p><button class="primary" data-action="reload">Réessayer</button></section>`;
}

function renderHome() {
  app.querySelector('[data-rules-preview]')?.rulesPreviewCleanup?.();
  stopMotion();
  mode = 'home';
  app.innerHTML = `<section class="screen home">${brand}
    <img class="home-emblem" src="assets/branding/home-emblem.svg" alt="" width="110" height="110">
    <p class="eyebrow">UN TÉLÉPHONE · HUMAINS OU IA</p>
    <h1>À chacun<br>son côté.</h1>
    <p>Tournez les roues. Faites sortir vos pions de 1 à 5 dans l’ordre. Gardez votre plateau pour vous.</p>
    <p class="muted" data-next-format>Prochaine partie : ${originalFormatLabel(tokenCountPreference)} · ${startingOrderLabel(tokenOrderPreference)}.</p>
    <div class="actions">
      ${session && !incompatibleSavedGame ? '<button class="primary" data-action="resume">Reprendre la partie</button>' : ''}
      <button class="${session && !incompatibleSavedGame ? 'secondary' : 'primary'}" data-action="new">Nouvelle partie</button>
      <button class="secondary" data-action="rules">Comment jouer</button>
      <button class="secondary" data-action="options">Options</button>
    </div>
    ${incompatibleSavedGame ? '<p class="muted" role="status">La partie enregistrée utilise un ancien réglage. Lance une nouvelle partie pour jouer avec le positionnement original. Elle reste conservée jusque-là.</p>' : ''}
    <div class="install-status" id="install-status">${offlineStatus()}</div>
    ${updateAvailable ? '<button class="secondary" data-action="update">Une mise à jour est disponible</button>' : ''}
    <p class="muted local-note">Sans compte · Partie enregistrée sur cet appareil<br><span data-release>Version 1.67</span></p></section>`;
}

function renderOptions() {
  app.querySelector('[data-rules-preview]')?.rulesPreviewCleanup?.();
  stopMotion();
  mode = 'options';
  app.innerHTML = `<section class="screen rules options">${brand}<p class="eyebrow">OPTIONS</p><h1 tabindex="-1">Tout à portée de main.</h1>
    <fieldset class="game-options"><legend>Prochaines parties</legend>
      <label class="field"><span>Glissières et pions</span><select name="token-count" aria-describedby="token-count-help"><option value="5" ${tokenCountPreference===5 ? 'selected' : ''}>Une glissière — 5 pions</option><option value="10" ${tokenCountPreference===10 ? 'selected' : ''}>Deux glissières — 10 pions</option></select></label>
      <p id="token-count-help" class="muted">Même calage et même départ du jeu original. Sors les pions de 1 à 5 dans chaque série. Une reprise ou une revanche conserve son format.</p>
      <label class="field"><span>Ordre de départ</span><select name="token-order" aria-describedby="token-order-help"><option value="ordered" ${tokenOrderPreference==='ordered' ? 'selected' : ''}>Dans l’ordre — 1 à 5</option><option value="shuffled" ${tokenOrderPreference==='shuffled' ? 'selected' : ''}>Jetons mélangés</option></select></label>
      <p id="token-order-help" class="muted">Le mélange donne la même combinaison aux deux faces. Les sorties restent de 1 à 5 dans chaque série. Une reprise ou une revanche garde son mélange initial.</p>
      <p class="muted" id="game-options-status" role="status">Ces choix s’appliquent aux nouvelles parties.</p>
    </fieldset>
    <fieldset class="game-options audio-options"><legend>Audio</legend>
      ${audioOption('game-sound', 'Sons du jeu', 'Volume des sons du jeu', 'Roues, jetons et jingles de victoire ou de défaite.', sound.enabled, sound.volume)}
      ${audioOption('music', 'Musique de fond', 'Volume de la musique', 'Jouée sur le plateau, avec un nouveau morceau à la fin de chaque piste.', musicEnabled, musicVolume)}
    </fieldset>
    <div class="actions"><button class="secondary" data-action="statistics">Statistiques</button><button class="secondary" data-action="share-app">Partager l’application</button><button class="secondary" data-action="install">Installer sur mon téléphone</button><button class="secondary" data-action="sound-help">Son : aide et test</button></div>
    <button class="primary" data-action="home">Retour à l’accueil</button></section>`;
  app.querySelector('[name="token-count"]').addEventListener('change', event => {
    const count = Number(event.target.value);
    if(![5,10].includes(count)) return;
    tokenCountPreference = count;
    let stored = true;
    try { localStorage.setItem('ddc-token-count', String(count)); } catch { stored = false; }
    app.querySelector('#game-options-status').textContent = stored
      ? 'Format enregistré pour les nouvelles parties. Une reprise ou une revanche garde son format.'
      : 'Format conservé pour cette fenêtre. Le navigateur ne permet pas son enregistrement.';
  });
  app.querySelector('[name="token-order"]').addEventListener('change', event => {
    const order = event.target.value;
    if(!['ordered','shuffled'].includes(order)) return;
    tokenOrderPreference = order;
    let stored = true;
    try { localStorage.setItem('ddc-token-order', order); } catch { stored = false; }
    app.querySelector('#game-options-status').textContent = stored
      ? 'Ordre de départ enregistré pour les nouvelles parties. Une reprise ou une revanche garde son mélange initial.'
      : 'Ordre de départ conservé pour cette fenêtre. Le navigateur ne permet pas son enregistrement.';
  });
  bindAudioOption('game-sound', SOUND_PREFERENCE_KEY, SOUND_VOLUME_KEY,
    enabled => sound.setEnabled(enabled), volume => sound.setVolume(volume));
  bindAudioOption('music', MUSIC_ENABLED_KEY, MUSIC_VOLUME_KEY, enabled => {
    musicEnabled = enabled;
    music.setEnabled(enabled);
  }, volume => {
    musicVolume = volume;
    music.setVolume(volume);
  });
  globalThis.window?.scrollTo?.(0, 0);
  focusFirst();
}

function saveAudioPreference(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* Optional preference. */ }
}

function audioOption(name, label, volumeLabel, description, enabled, volume) {
  return `<div class="audio-option">
    <label class="audio-check"><input type="checkbox" name="${name}" aria-describedby="${name}-help" ${enabled ? 'checked' : ''}><span>${label}</span></label>
    <p class="muted" id="${name}-help">${description}</p>
    <label class="audio-volume"><span>${volumeLabel}</span><span data-volume-for="${name}" aria-hidden="true">${volume} %</span>
      <input type="range" name="${name}-volume" min="0" max="100" step="1" value="${volume}" aria-valuetext="${volume} %" ${enabled ? '' : 'disabled'}>
    </label>
  </div>`;
}

function bindAudioOption(name, enabledKey, volumeKey, setEnabled, setVolume) {
  const enabled = app.querySelector(`[name="${name}"]`);
  const volume = app.querySelector(`[name="${name}-volume"]`);
  const readout = app.querySelector(`[data-volume-for="${name}"]`);
  enabled.addEventListener('change', () => {
    setEnabled(enabled.checked);
    saveAudioPreference(enabledKey, enabled.checked ? 'on' : 'off');
    volume.disabled = !enabled.checked;
  });
  volume.addEventListener('input', () => {
    setVolume(Number(volume.value));
    saveAudioPreference(volumeKey, volume.value);
    readout.textContent = `${volume.value} %`;
    volume.setAttribute('aria-valuetext', readout.textContent);
  });
}

function renderAppShare() {
  stopMotion();
  mode = 'app-share';
  shareRequest++;
  const nativeShare = typeof navigator.share === 'function';
  app.innerHTML = `<section class="screen app-share">${brand}
    <h1 tabindex="-1">Partager l’application</h1>
    <p>Scanne ce QR code avec un autre téléphone pour ouvrir Cascado.</p>
    <img class="app-share-qr" src="${APP_QR_ASSET}" width="740" height="740" alt="QR code pour ouvrir l’application Cascado">
    <label class="field"><span>Lien de l’application</span><input id="app-share-link" type="url" readonly value="${APP_PUBLIC_URL}" spellcheck="false"></label>
    <div class="actions">${nativeShare ? '<button class="primary" data-action="share-send">Partager le lien</button>' : ''}<button class="${nativeShare ? 'secondary' : 'primary'}" data-action="share-copy">Copier le lien</button></div>
    <p class="muted app-share-status" id="share-status" role="status" aria-live="polite">Le lien ouvre l’application, sans données de partie.</p>
    <button class="secondary" data-action="options">Retour aux options</button></section>`;
  focusFirst();
}

async function performAppShare(copyOnly = false) {
  if(mode !== 'app-share') return;
  const buttons = [...app.querySelectorAll('[data-action="share-send"], [data-action="share-copy"]')];
  if(buttons.some(button => button.disabled)) return;
  const request = ++shareRequest;
  buttons.forEach(button => { button.disabled = true; });
  const result = await (copyOnly ? copyAppLink() : shareAppLink());
  if(mode !== 'app-share' || request !== shareRequest) return;
  buttons.forEach(button => { button.disabled = false; });
  app.querySelector('#share-status').textContent = {
    shared: 'Lien partagé.',
    copied: 'Lien copié ! Tu peux le coller dans un message.',
    cancelled: 'Partage annulé.',
    manual: 'Sélectionne le lien ci-dessus pour le copier.',
  }[result];
  if(result === 'manual') {
    const input = app.querySelector('#app-share-link');
    input.focus({ preventScroll: true });
    input.select();
  }
}

function cancelSoundTest() {
  soundTestRequest++;
  if(soundTestTimer !== null) clearTimeout(soundTestTimer);
  soundTestTimer = null;
  const cancel = soundTestCancel;
  soundTestCancel = null;
  cancel?.('cancelled');
  const button = app.querySelector('[data-action="sound-test"]');
  if(button) button.disabled = false;
}

function renderSoundHelp() {
  stopMotion();
  mode = 'sound-help';
  app.innerHTML = `<section class="screen rules">${brand}<h1>Retrouver le son</h1>
    <p>Ce bouton relance le son du jeu et joue un clic de test.</p>
    <button class="primary" data-action="sound-test">Activer et tester le son</button>
    <p role="status" aria-live="polite" id="sound-test-status">Vérifie le volume des sons du jeu dans les options. Sur iPhone, désactive aussi le mode silencieux pour cet essai et augmente le volume multimédia.</p>
    <p class="muted">Si le son ne revient pas, ferme puis rouvre l’onglet et réessaie. Conserve les données du site pour garder ta partie.</p>
    <button class="secondary" data-action="options">Retour aux options</button></section>`;
  focusFirst();
}

async function testSound() {
  if(mode !== 'sound-help' || soundTestTimer !== null) return;
  cancelSoundTest();
  const request = soundTestRequest;
  const status = app.querySelector('#sound-test-status');
  const button = app.querySelector('[data-action="sound-test"]');
  if(button) button.disabled = true;
  status.textContent = 'Activation du son…';
  sound.setEnabled(true);
  try { localStorage.setItem(SOUND_PREFERENCE_KEY,'on'); } catch { /* Optional preference. */ }
  const timeout = new Promise(resolve => {
    soundTestCancel = resolve;
    soundTestTimer = setTimeout(() => resolve('timeout'),2500);
  });
  let result;
  try { result = await Promise.race([sound.confirmEnabled(),timeout]); }
  catch { result = false; }
  if(request !== soundTestRequest || mode !== 'sound-help') return;
  cancelSoundTest();
  if(result !== true) sound.stop();
  status.textContent = result === true
    ? 'Le clic de test a été lancé. Si tu ne l’entends pas, vérifie le mode silencieux, le volume multimédia et les écouteurs Bluetooth.'
    : 'Le navigateur n’a pas démarré le son. Appuie à nouveau sur le bouton ; si cela persiste, ferme puis rouvre l’onglet et réessaie.';
}


function ensureStatisticsIdentity(game) {
  if(typeof game.statsId === 'string' && game.statsId.trim() && game.statsId.length <= 128) return false;
  game.statsId = crypto.randomUUID();
  return true;
}

async function ensureLegacyStatisticsIdentity(game) {
  if(typeof game.statsId === 'string' && game.statsId.trim() && game.statsId.length <= 128) return false;
  // Two windows upgrading the same old save must agree on its identity.
  const snapshot = {...game};
  delete snapshot.statsId;
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(snapshot)));
  game.statsId = `legacy-${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('')}`;
  return true;
}

function statisticsBackButton() {
  return `<button class="secondary" data-action="statistics-back">${statisticsReturn === 'result' ? 'Retour au résultat' : statisticsReturn === 'options' ? 'Retour aux options' : 'Retour à l’accueil'}</button>`;
}

async function renderStatistics(message = '', keepReturn = false) {
  if(!keepReturn) statisticsReturn = mode === 'result' ? 'result' : mode === 'options' ? 'options' : 'home';
  stopMotion();
  mode = 'statistics';
  const request = ++statisticsRequest;
  app.innerHTML = `<section class="screen statistics">${brand}<h1 tabindex="-1">Statistiques</h1><p role="status">Chargement…</p>${statisticsBackButton()}</section>`;
  try {
    const data = await loadStatistics();
    if(mode !== 'statistics' || request !== statisticsRequest) return;
    statisticsData = data;
    drawStatistics(data,message);
  } catch {
    if(mode !== 'statistics' || request !== statisticsRequest) return;
    app.innerHTML = `<section class="screen statistics">${brand}<h1 tabindex="-1">Statistiques indisponibles</h1><p>Impossible de lire les statistiques sur cet appareil. Réessaie dans un instant.</p><button class="primary" data-action="statistics-retry">Réessayer</button>${statisticsBackButton()}</section>`;
    focusFirst();
  }
}

function drawStatistics(data, message = '') {
  const totalGamesAll = data.totalGames;
  const format = value => new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(value);
  const average = data.totalGames ? format(data.totalTurns / data.totalGames) : '—';
  const profiles = [...data.profiles].sort((a,b) => b.wins - a.wins || b.played - a.played || a.name.localeCompare(b.name,'fr'));
  app.innerHTML = `<section class="screen statistics">${brand}<p class="eyebrow">SUR CET APPAREIL</p><h1 tabindex="-1">Statistiques</h1>
    ${message ? `<p class="statistics-notice" role="status">${escape(message)}</p>` : ''}
    <div class="statistics-summary"><div><strong>${format(data.totalGames)}</strong><span>Parties terminées</span></div><div><strong>${average}</strong><span>Tours en moyenne</span></div></div>
    <dl class="statistics-modes"><div><dt>Humain / humain</dt><dd>${format(data.modes.humanHuman)}</dd></div><div><dt>Humain / IA</dt><dd>${format(data.modes.humanAI)}</dd></div><div><dt>IA / IA</dt><dd>${format(data.modes.aiAI)}</dd></div></dl>
    ${profiles.length ? `<div class="statistics-profiles">${profiles.map(profile => `<article class="statistics-profile"><div class="statistics-player"><div><h2>${escape(profile.name)}</h2><p>${profile.controller === 'ai' ? `IA · ${levelLabel(profile.level)}` : 'Humain'}</p></div><span>${Math.round(profile.wins / profile.played * 100)} %<small>de victoires</small></span></div><dl><div><dt>Parties</dt><dd>${format(profile.played)}</dd></div><div><dt>Victoires</dt><dd>${format(profile.wins)}</dd></div><div><dt>Défaites</dt><dd>${format(profile.losses)}</dd></div><div><dt>Égalités</dt><dd>${format(profile.draws)}</dd></div></dl></article>`).join('')}</div><p class="muted statistics-note">Les profils sont regroupés par prénom et type de joueur. Chaque niveau d’IA a ses propres scores.</p>` : '<div class="statistics-empty"><h2>Aucune partie terminée</h2><p>Les scores apparaîtront après l’annonce de ton premier résultat.</p></div>'}
    <p class="muted statistics-note">Les résultats des versions précédentes sont conservés. Seuls les résultats annoncés sont comptés, dans ce navigateur et sur cet appareil.</p>
    <div class="actions">${statisticsBackButton()}<button class="danger" data-action="statistics-reset" ${totalGamesAll ? '' : 'disabled'}>Remettre toutes les statistiques à zéro</button></div></section>`;
  focusFirst();
}

function confirmStatisticsReset(message = '') {
  if(!statisticsData?.totalGames) return;
  mode = 'statistics-reset';
  armStage();
  app.innerHTML = `<section class="screen statistics statistics-reset">${brand}<p class="eyebrow">STATISTIQUES</p><h1 tabindex="-1">Tout remettre à zéro ?</h1><p>Les compteurs et les profils des statistiques seront effacés définitivement.</p><p>Ta partie en cours et tes réglages seront conservés. Les anciens résultats ne seront pas comptés à nouveau.</p>${message ? `<p role="alert">${escape(message)}</p>` : ''}<div class="actions"><button class="primary" data-action="statistics-cancel">Annuler</button><button class="danger" data-action="statistics-reset-confirm">Oui, remettre à zéro</button></div></section>`;
  focusFirst();
}

async function clearStatistics() {
  if(mode !== 'statistics-reset') return;
  const request = ++statisticsRequest;
  mode = 'statistics-resetting';
  app.querySelectorAll('button').forEach(button => button.disabled = true);
  try {
    await resetStatistics();
    if(mode !== 'statistics-resetting' || request !== statisticsRequest) return;
    await renderStatistics('Les statistiques ont été remises à zéro.',true);
  } catch {
    if(mode === 'statistics-resetting' && request === statisticsRequest) confirmStatisticsReset('La remise à zéro n’a pas pu être enregistrée. Réessaie.');
  }
}

function offlineStatus() {
  return cacheReady ? '● Prêt hors ligne' : ('serviceWorker' in navigator ? 'Préparation du jeu hors ligne…' : 'Mode navigateur');
}

function prepare(replace = false, rematch = false) {
  stopMotion();
  mode = 'preparation';
  const count = rematch && session ? tokenTotal(session.game.geometryVersion) : tokenCountPreference;
  const geometryVersion = getGameSet('reference', count).geometryVersion;
  const order = rematch && session ? tokenOrderMode(session.game) : tokenOrderPreference;
  const tokenSeed = order === 'shuffled' && rematch ? session.game.tokenStart.seed : null;
  const names = [0, 1].map(index => {
    const previous = session?.game.gameMode && session.game.gameMode !== 'classic' ? null : session?.game.players[index];
    const savedName = previous && playerSettings(previous).controller === 'human' ? normalizeHumanName(previous.name) : null;
    return (humanRoster.names.includes(savedName) ? savedName : null) || humanRoster.lastNames[index] || '';
  });
  const settings = [0, 1].map(index => playerSettings(session?.game.players[index]));
  const fields = [0, 1].map(index => {
    const seat = index + 1;
    const config = settings[index];
    const knownIndex = humanRoster.names.indexOf(names[index]);
    const showNames = config.controller === 'human';
    return `<fieldset class="player-setup" data-player-seat="${seat}"><legend>${index ? '◆' : '●'} Joueur ${seat}</legend>
      <label class="field" data-controller-field><span>Joueur ${seat}</span><select name="controller${seat}"><option value="human" ${config.controller === 'human' ? 'selected' : ''}>Humain</option><option value="ai" ${config.controller === 'ai' ? 'selected' : ''}>IA</option></select></label>
      <div class="human-name-fields" data-human-fields ${showNames ? '' : 'hidden'}>
        <div class="field"><label for="saved-name${seat}">Nom du joueur ${seat}</label><div class="name-choice-row"><select id="saved-name${seat}" name="saved-name${seat}" ${showNames ? '' : 'disabled'}>${humanRoster.names.map((name, position) => `<option value="${position}" ${position===knownIndex ? 'selected' : ''}>${escape(name)}</option>`).join('')}<option value="new" ${knownIndex<0 ? 'selected' : ''}>Créer un nouveau nom…</option></select><button type="button" class="forget-name" data-remove-name ${knownIndex<0 ? 'hidden' : ''} aria-label="${escape(`Supprimer le nom mémorisé ${names[index]}`)}" title="Supprimer ce nom de la liste"><span aria-hidden="true">×</span></button></div></div>
        <label class="field" data-new-name ${knownIndex<0 ? '' : 'hidden'}><span>Nouveau nom du joueur ${seat}</span><input name="player${seat}" autocomplete="off" maxlength="20" ${knownIndex<0 && showNames ? 'required' : 'disabled'} value="${escape(names[index])}"></label>
      </div>
      <label class="field ai-level" ${config.controller === 'ai' ? '' : 'hidden'}><span>Niveau de l’IA ${seat}</span><select name="level${seat}" ${config.controller === 'ai' ? '' : 'disabled'}>${AI_LEVELS.map(level => `<option value="${level.id}" ${config.level === level.id ? 'selected' : ''}>${level.label}</option>`).join('')}</select></label></fieldset>`;
  }).join('');
  app.innerHTML = `<section class="screen preparation">${brand}<p class="eyebrow">${rematch ? 'REVANCHE' : 'NOUVELLE PARTIE'}</p><h1>Qui joue ?</h1><p>Choisis un nom enregistré ou crée-en un nouveau. Les noms restent sur cet appareil.</p>
    <form id="setup">${fields}<div data-setup-speed ${settings.some(config => config.controller === 'ai') ? '' : 'hidden'}>${speedSlot()}</div>
    <p class="muted">Positionnement original · ${originalFormatLabel(count)} · ${startingOrderLabel(order)}.<br>Le premier joueur sera tiré au sort au lancement.</p>
    <p class="muted roster-status" id="roster-status" role="status" aria-live="polite" hidden></p>
    ${replace ? '<p class="replacement-note">Démarrer remplacera la partie enregistrée sur cet appareil.</p>' : ''}
    <button class="primary" type="submit">${replace ? 'Remplacer et commencer' : 'Commencer la partie'}</button></form>
    <button class="secondary" data-action="home">Retour</button></section>`;
  globalThis.window?.scrollTo?.(0, 0);
  const controllerFields = [...app.querySelectorAll('select[name^="controller"]')];
  const syncPlayers = () => {
    controllerFields.forEach(control => {
      const aiPlayer = control.value === 'ai';
      const group = control.closest('fieldset');
      const field = group.querySelector('.ai-level');
      field.hidden = !aiPlayer;
      field.querySelector('select').disabled = !aiPlayer;
      group.querySelector('[data-human-fields]').hidden = aiPlayer;
      const choice = group.querySelector('select[name^="saved-name"]');
      const input = group.querySelector('input[name^="player"]');
      choice.disabled = aiPlayer;
      input.disabled = aiPlayer || choice.value !== 'new';
      input.required = !input.disabled;
    });
    app.querySelector('[data-setup-speed]').hidden = !controllerFields.some(control => control.value === 'ai');
    syncSpeedPanel();
  };
  controllerFields.forEach(control => control.addEventListener('change', syncPlayers));
  const syncNameChoice = (control, clearNew = false) => {
    const group = control.closest('fieldset');
    const fresh = control.value === 'new';
    const input = group.querySelector('input[name^="player"]');
    const remove = group.querySelector('[data-remove-name]');
    input.setCustomValidity('');
    group.querySelector('[data-new-name]').hidden = !fresh;
    input.disabled = !fresh || control.disabled;
    input.required = !input.disabled;
    remove.hidden = fresh;
    if(!fresh) remove.setAttribute('aria-label', `Supprimer le nom mémorisé ${humanRoster.names[Number(control.value)]}`);
    if(fresh && clearNew) input.value = '';
  };
  app.querySelectorAll('select[name^="saved-name"]').forEach(control => control.addEventListener('change', () => {
    syncNameChoice(control, true);
    if(control.value === 'new') control.closest('fieldset').querySelector('input[name^="player"]').focus({preventScroll:true});
  }));
  app.querySelectorAll('[data-remove-name]').forEach(button => button.addEventListener('click', () => {
    const choice = button.closest('fieldset').querySelector('select[name^="saved-name"]');
    if(choice.disabled || choice.value === 'new') return;
    const name = humanRoster.names[Number(choice.value)];
    if(!name) return;
    // Capture identities before rebuilding the lists: their indices will shift.
    const choices = [...app.querySelectorAll('select[name^="saved-name"]')].map(control => ({
      control, name:control.value === 'new' ? null : humanRoster.names[Number(control.value)],
    }));
    humanRoster = removeHumanName(humanRoster, name);
    for(const entry of choices) {
      const index = entry.name ? humanRoster.names.indexOf(entry.name) : -1;
      entry.control.innerHTML = humanRoster.names.map((known, position) => `<option value="${position}">${escape(known)}</option>`).join('') + '<option value="new">Créer un nouveau nom…</option>';
      entry.control.value = index < 0 ? 'new' : String(index);
      syncNameChoice(entry.control, Boolean(entry.name) && index < 0);
    }
    const status = app.querySelector('#roster-status');
    status.textContent = `« ${name} » a été retiré des noms mémorisés.`;
    status.hidden = false;
    choice.closest('fieldset').querySelector('input[name^="player"]').focus({preventScroll:true});
  }));
  app.querySelectorAll('input[name^="player"]').forEach(input => input.addEventListener('input', () => input.setCustomValidity('')));
  app.querySelector('#setup').addEventListener('submit', async event => {
    event.preventDefault();
    if (!storageReady || failed) return;
    const data = new FormData(event.currentTarget);
    const configurations = [1, 2].map(seat => playerSettings({controller:data.get(`controller${seat}`),level:data.get(`level${seat}`)}));
    const chosenNames = configurations.map((config, index) => {
      if(config.controller === 'ai') return `IA ${index+1}`;
      const selectedName = data.get(`saved-name${index+1}`);
      const known = typeof selectedName === 'string' && /^\d+$/.test(selectedName) ? humanRoster.names[Number(selectedName)] : null;
      return normalizeHumanName(known ?? data.get(`player${index+1}`));
    });
    const emptyName = chosenNames.findIndex(name => !name);
    if(emptyName >= 0) {
      const input = app.querySelector(`[name="player${emptyName+1}"]`);
      input?.setCustomValidity('Saisis un nom pour ce joueur.');
      input?.reportValidity();
      return;
    }
    const chosenStarter = crypto.getRandomValues(new Uint8Array(1))[0] & 1;
    const game = configurePlayers(createGame(chosenNames, chosenStarter, geometryVersion), configurations);
    configureStartingPosition(game, {mode:ORIGINAL_START_MODE, seed:1}, 1);
    const seed = order === 'shuffled' ? tokenSeed ?? crypto.getRandomValues(new Uint32Array(1))[0] : 1;
    configureStartingTokens(game, order, seed);
    humanRoster = rememberHumanNames(humanRoster, chosenNames.map((name, index) => configurations[index].controller === 'human' ? name : null));
    ensureStatisticsIdentity(game);
    session = newSession(game);
    incompatibleSavedGame = false;
    app.dataset.geometryVersion = game.geometryVersion;
    app.dataset.gameSet = game.gameSetId;
    const created = session;
    session.game.starter = chosenStarter;
    selected = null;
    if(mixedGame() && !landscape() && !document.hidden) {
      stopMotion();
      if(event.isTrusted) music.unlock();
      renderPlay(true);
      lockBoardForTransition();
    } else renderMask();
    const generation = aiGeneration;
    sound.unlock();
    await persist({type:'new-game'});
    if(session === created && generation === aiGeneration && ['ai-ready','transition'].includes(mode) && !failed && !document.hidden) await confirmReveal();
  });
}

const phoneIcon = `<svg class="phone-icon" viewBox="0 0 140 140" aria-hidden="true"><circle cx="60" cy="70" r="53" fill="#214c5e"/><rect x="38" y="29" width="45" height="82" rx="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M52 37h16M55 102h10M102 70h27m-9-9 9 9-9 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function renderMask() {
  if (!session || incompatibleSavedGame) return renderHome();
  stopMotion(false);
  mode = landscape() ? 'landscape' : 'handoff';
  selected = session.game.engaged ?? session.game.selectedWheel ?? selected;
  armStage();
  if (mode === 'landscape') {
    app.innerHTML = `<section class="screen landscape">${brand}${phoneIcon}<h1>Remets le téléphone en portrait</h1><p>Le jeu est en pause et le plateau reste masqué.</p></section>`;
    return;
  }
  if(mixedGame()) {
    app.innerHTML = `<section class="screen handoff">${brand}<button class="handoff-home" data-action="home">Accueil</button><p class="eyebrow">PARTIE EN PAUSE</p>${phoneIcon}<h1 class="handoff-title" tabindex="-1">Prêt à reprendre ?</h1><p>Ton plateau restera affiché pendant le tour de l’IA.</p><div class="handoff-actions"><button class="primary" data-action="identify">Reprendre la partie</button></div></section>`;
    focusFirst();
    return;
  }
  if(isAIPlayer(session.game, recipientOf(session))) return renderAIReady();
  app.innerHTML = `<section class="screen handoff" style="--player-color:${player().color};--name-length:${Math.max(1,player().name.length)}">${brand}<button class="handoff-home" data-action="home">Accueil</button><p class="eyebrow">PASSAGE DU TÉLÉPHONE</p>${phoneIcon}
    <h1 class="handoff-title" tabindex="-1">Passe le téléphone<br><strong>à ${playerName()}</strong></h1><div class="symbol" aria-hidden="true">${symbol(player().symbol)}</div>
    <p>${playerName()}, appuie quand tu l’as en main.</p><div class="handoff-actions"><button class="primary" data-action="identify">Je suis ${playerName()} —<br>afficher mon plateau</button><p class="muted">Un appui affiche ton plateau.</p></div></section>`;
  focusFirst();
}

function renderAIReady(message = '') {
  mode = 'ai-ready';
  armStage();
  const duel = aiDuel();
  const series = seriesOf(session.game);
  if(series) {
    const complete = series.completed === series.target;
    app.innerHTML = `<section class="screen ai-wait series-screen">${brand}<p class="eyebrow">SIMULATION IA CONTRE IA</p><h1 tabindex="-1">${complete ? 'Série terminée' : 'Série en pause'}</h1><p>${message || `${series.completed} / ${series.target} parties terminées. ${complete ? 'Le bilan est prêt.' : session.phase === 'revealed-result' ? `La prochaine partie est la ${series.completed+1}.` : `Partie ${series.round} en cours.`}`}</p>${seriesScore(series)}${complete ? '' : headlessSeries() ? '<p class="muted">Simulation sans plateau, à pleine vitesse.</p>' : speedSlot()}<div class="actions"><button class="primary" data-action="ai-start">${complete ? 'Voir le bilan' : 'Reprendre la série'}</button><button class="secondary" data-action="home">Accueil</button></div></section>`;
    focusFirst();
    return;
  }
  app.innerHTML = `<section class="screen ai-wait ai-ready">${brand}<p class="eyebrow">${duel ? 'IA CONTRE IA' : 'TOUR DE L’IA'}</p><div class="avatar" aria-hidden="true">◉</div><h1 tabindex="-1">${duel ? 'Le duel est en pause' : `${playerName()} attend`}</h1><p>${message || (duel ? 'Les deux IA joueront à tour de rôle. Tu peux regarder et mettre la partie en pause.' : 'Tu suivras les roues sur ton plateau pendant le tour de l’IA.')}</p>${speedSlot()}<div class="actions"><button class="primary" data-action="ai-start">${duel ? (session.game.turn === 1 && !session.game.engaged ? 'Démarrer le duel' : 'Reprendre le duel') : 'Reprendre le tour de l’IA'}</button><button class="secondary" data-action="home">Accueil</button></div></section>`;
  focusFirst();
}

function soundIcon() {
  return `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>${sound.enabled ? '<path d="M16 8c3 2 3 6 0 8M19 5c5 4 5 10 0 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' : '<path d="m17 9 5 6m0-6-5 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>'}</svg>`;
}

function renderPlay(spectate = false) {
  if(session) { app.dataset.geometryVersion = session.game.geometryVersion; app.dataset.gameSet = gameSetIdForGeometry(session.game.geometryVersion); }
  if (!session || landscape() || document.hidden) return renderMask();
  mode = spectate ? 'ai-play' : 'play';
  if (session.game.engaged) selected = session.game.engaged;
  const view = displayedView();
  const mixed = mixedGame();
  const endTurnButton = `<button class="primary end-turn" data-action="end" disabled>${mixed ? 'Terminer mon tour' : 'Terminer et masquer'}</button>`;
  // Keep the human's surface, layout and native speed control in place between
  // turns. Only the shared wheels and the active-turn labels change.
  const sameBoard = mixed && app.querySelector(`.play[data-face-index="${view.faceIndex}"]`);
  if(!sameBoard) app.innerHTML = `<section class="screen play" data-face-index="${view.faceIndex}" role="group" tabindex="0" style="--player-color:${view.color}">
    <div class="topbar">${brand}${seriesOf(session.game) ? `<span class="series-counter">Partie ${session.game.series.round} / ${session.game.series.target}</span>` : ''}<div class="topbar-actions">${sound.available ? `<button class="audio-toggle" data-action="sound" aria-label="${sound.enabled ? 'Couper les sons du jeu' : 'Activer les sons du jeu'}" aria-pressed="${sound.enabled}">${soundIcon()}</button>` : ''}<button class="pause" aria-label="Mettre en pause et masquer" data-action="pause">Ⅱ</button></div></div>
    <h1 class="player-title"><span class="symbol" aria-hidden="true">${symbol(view.symbol)}</span><span></span></h1>
    <span class="game-set-tag" data-game-set-label>${escape(gameSetLabel(session.game))}</span>
    <div class="progress"></div>
    <div class="board-wrap">${renderBoard({...view, selected, readOnly:spectate}, {opponentProgress:getOpponentProgress(session.game,view.faceIndex)})}</div>
    <div class="wheel-status"><span id="selection-label"></span><span id="restriction-label" role="status" aria-live="polite" aria-atomic="true"></span></div>
    <p class="alignment-help" id="alignment-help"></p>
    <div class="rotation-row"><div class="surface-help" id="rotation-readout" role="slider" tabindex="-1" aria-label="Rotation de la roue sélectionnée, flèches gauche et droite" aria-describedby="alignment-help" aria-valuemin="0" aria-valuemax="360" aria-valuenow="0" aria-disabled="true"></div>${mixed ? speedSlot(true) : ''}</div>
    ${spectate && !mixed ? speedSlot(false,true) : endTurnButton}<p class="sr-only" id="play-message" aria-live="polite"></p>
  </section>`;
  const surface = app.querySelector('.play');
  surface.classList.toggle('is-ai-play',spectate);
  surface.classList.toggle('has-ai-opponent',mixed);
  surface.classList.toggle('sound-muted',!sound.available);
  surface.setAttribute('aria-label',spectate ? (mixed ? `Plateau de ${view.name}, tour de l’IA. Les roues tournent automatiquement.` : 'Duel d’IA, plateau observé.') : 'Plateau de jeu. Maintiens une roue ou juste autour, puis fais glisser le doigt autour de son centre pour tourner.');
  if(sameBoard) refreshPlay();
  else updatePlayUI(view);
  syncBackgroundMusic();
}

function updatePlayUI(view = displayedView()) {
  if (!boardVisible()) return;
  const spectate = mode === 'ai-play';
  const guidedStop = !spectate && surfacePress?.guide?.activeStop;
  const mixed = mixedGame();
  const activeName = session.game.players[session.game.active].name;
  const title = mixed ? `Plateau de ${view.name}` : (spectate ? view.name : `À toi, ${view.name}`);
  app.querySelector('.player-title > span:last-child').textContent = title;
  const nextTokens = view.nextBySeries.map((next, lane) => {
    const { color, label, symbol } = seriesAppearance(view, lane);
    return `<b style="background:${color}" aria-label="${label}, ${next > 5 ? 'terminée' : `prochain jeton ${next}`}"><small aria-hidden="true">${view.totalTokens > 5 ? symbol : ''}</small>${next > 5 ? '✓' : next}</b>`;
  }).join('');
  app.querySelector('.progress').innerHTML = `<span><span class="next-label">${view.totalTokens > 5 ? 'PROCHAINS' : 'PROCHAIN JETON'}</span> <span class="series-next">${nextTokens}</span></span><span>${view.exited.length} / ${view.totalTokens} arrivés</span>`;
  app.querySelector('#selection-label').textContent = selected ? `Roue ${selected} ${guidedStop ? 'calée' : session.game.engaged ? 'engagée' : 'sélectionnée'}` : spectate ? 'L’IA réfléchit…' : 'Choisis une roue';
  const rule = wheelRestrictionMessage(view,{watchingOpponent:view.faceIndex !== session.game.active});
  const ruleText = rule.text || (spectate ? `IA · ${levelLabel(playerSettings(session.game.players[session.game.active]).level)}` : 'Rotation guidée');
  const ruleLabel = app.querySelector('#restriction-label');
  if(ruleLabel.textContent !== ruleText) ruleLabel.textContent = ruleText;
  const ruleStatus = app.querySelector('.wheel-status');
  ruleStatus.dataset.wheelRule = rule.kind;
  ruleStatus.classList.toggle('has-wheel-rule',rule.kind !== 'none');
  const help = app.querySelector('#alignment-help');
  help.textContent = spectate ? (app.dataset.aiPhase === 'falling' ? (mixed ? 'Tes jetons descendent…' : 'Les jetons descendent…') : app.dataset.aiPhase === 'settling' ? 'Le mouvement est terminé.' : selected && app.dataset.aiPhase !== 'thinking' ? `L’IA ${app.dataset.aiPhase === 'selected' ? 'choisit' : 'tourne'} la roue ${selected}.` : 'L’IA prépare son mouvement…') : alignmentHint(view,selected);
  const end = app.querySelector('[data-action="end"]');
  if(end) {
    end.disabled = spectate || !session.game.engaged || Boolean(surfacePress);
    end.textContent = spectate ? `${activeName} joue…` : mixed ? 'Terminer mon tour' : 'Terminer et masquer';
  }
  app.querySelector('.play').classList.toggle('is-dragging',surfacePress?.kind==='pointer');
  const readout = app.querySelector('#rotation-readout');
  readout.tabIndex = selected && !spectate ? 0 : -1;
  readout.setAttribute('aria-disabled', String(!selected || spectate));
  readout.setAttribute('aria-label',spectate ? 'Rotation jouée par l’IA' : 'Rotation de la roue sélectionnée, flèches gauche et droite');
  const angle = selected ? Math.round(view.angles[selected-1]) % 360 : 0;
  readout.setAttribute('aria-valuenow',String(angle));
  readout.setAttribute('aria-valuetext', spectate ? (selected ? `Roue ${selected}, ${angle} degrés.` : 'L’IA prépare son mouvement.') : selected ? `Roue ${selected}, ${angle} degrés.${guidedStop ? ' Position calée.' : ''} Flèche droite : sens horaire ; flèche gauche : sens antihoraire.` : 'Sélectionne une roue pour tourner.');
  readout.textContent = spectate ? (mixed ? `Tour de l’IA · ${activeName}` : `Tour ${session.game.turn} · ${activeName}`) : guidedStop ? 'Calée · poursuis pour continuer' : mixed ? 'À toi de jouer' : 'Tourne · les passages te guident';
  paintRotationGuide();
  syncSpeedPanel();
}

// Saving a turn never grants control of the next turn before its durable commit.
// Mixed play keeps the same board visible throughout this short transition.
function lockBoardForTransition() {
  mode = 'transition';
  const surface = app.querySelector('.play');
  if(!surface) return;
  surface.classList.add('is-ai-play');
  app.querySelectorAll('[data-wheel],#rotation-readout').forEach(node => {
    node.setAttribute('aria-disabled','true');
    node.tabIndex = -1;
  });
  const end = app.querySelector('[data-action="end"]');
  if(end) end.disabled = true;
  syncBackgroundMusic();
}

function refreshPlay(beforeView = null, events = [], directRotation = false) {
  if (!boardVisible()) return;
  const view = displayedView();
  const container=app.querySelector('.board-wrap');
  if(!beforeView)cancelBoardMotion(container);
  container.innerHTML=renderBoard({...view,selected,readOnly:mode === 'ai-play'}, {opponentProgress:getOpponentProgress(session.game,view.faceIndex)});
  const profile = aiSpeedProfile(aiSpeed);
  const aiTurn = mode === 'ai-play';
  const full = aiTurn && profile.full;
  const audible = () => !aiTurn || !aiSpeedProfile(aiSpeed).full;
  if(beforeView)animateBoard(container,beforeView,view,{events,directRotation,reducedMotion:full ? true : undefined,durationScale:aiTurn && !full ? AI_TOKEN_DURATION_SCALE / profile.rate : 1,onSlide:()=>{if(audible())sound.slide();},onDrop:()=>{if(audible())sound.drop();}});
  updatePlayUI(view);
  paintAlignmentFeedback();
}

function soundOpponentFalls(newBatches, viewerFaceIndex) {
  if (!boardVisible() || document.hidden || (mode === 'ai-play' && aiSpeedProfile(aiSpeed).full)) return;
  // Only the presence of a new opponent cascade reaches audio. Its paths,
  // token numbers and verdict never enter the displayed animation or timers.
  if (hasOpponentFall(newBatches, viewerFaceIndex)) sound.opponentFall();
}

function paintAlignmentFeedback() {
  app.querySelectorAll('[data-magnet-feedback]').forEach(node => node.remove());
  const id = alignmentFeedback.wheel;
  if (mode !== 'play' || !id || selected !== id) return;
  const target = app.querySelector(`[data-wheel="${id}"]`);
  const center = wheelCenter(id, session.game.active);
  if (!target || !center) return;
  const halo = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  halo.setAttribute('data-magnet-feedback', String(id));
  halo.setAttribute('class', 'magnet-feedback');
  halo.setAttribute('aria-hidden', 'true');
  halo.innerHTML = `<circle cx="${center.x}" cy="${center.y}" r="${center.radius + 8}" class="magnet-feedback-ring"/><circle cx="${center.x}" cy="${center.y}" r="14" class="magnet-feedback-hub"/>`;
  target.append(halo);
}

function paintRotationGuide() {
  app.querySelectorAll('[data-guide-target]').forEach(node => node.removeAttribute('data-guide-target'));
  const surface = app.querySelector('.play');
  if(!surface) return;
  const stop = mode === 'play' && surfacePress?.kind === 'pointer' ? surfacePress.guide?.activeStop : null;
  surface.dataset.guideState = stop?.kind ?? 'free';
  if(!stop) return;
  for(const port of stop.portIds) app.querySelector(`[data-port="${port}"]`)?.setAttribute('data-guide-target', stop.kind);
}

function applyRotations(localDeltas, directRotation = false, rotationGuide = null, passageTracker = null) {
  if (mode !== 'play' || !selected) return false;
  const before = displayedView();
  const firstNewEvent=session.game.events.length;
  const steps=[];
  let passageOpened = false;
  for(const localDelta of localDeltas){
    if(!Number.isFinite(localDelta)||!localDelta)continue;
    const physical=localDelta*(session.game.active===0?1:-1);
    const delta=directRotation
      ? (rotationGuide?advanceRotationGuide(rotationGuide,physical):physical)
      : rotationDetentDelta(selected,session.game.angles[selected-1],Math.sign(physical),session.game.geometryVersion);
    const start = session.game.angles[selected - 1];
    if(rotate(session.game,selected,delta,{stopOnVerdict:true})) {
      const direction = Math.sign(delta);
      const travel = session.game.verdict
        ? direction * normalizeAngle(direction * (session.game.angles[selected - 1] - start))
        : delta;
      steps.push(travel);
      // Feedback follows actual displayed movement and the common opening of
      // two own-face wheels. A preparation stop alone never produces a click.
      if(directRotation && passageTracker
        && advancePassageFeedbackTracker(passageTracker,travel*(session.game.active===0?1:-1))>0) passageOpened=true;
      if(session.game.verdict) break;
    }
  }
  if(!steps.length){if(rotationGuide)updatePlayUI();return false;}
  const newBatches=session.game.events.slice(firstNewEvent);
  const transfers=visibleTransfers(newBatches,session.game.active);
  if (!passageOpened) sound.turn(steps.reduce((sum,delta)=>sum+Math.abs(delta),0));
  refreshPlay(before,transfers,directRotation);
  soundOpponentFalls(newBatches,session.game.active);
  if(passageOpened)alignmentFeedback.pulse(selected);
  persist({type:'rotation',wheel:selected,delta:steps.reduce((sum,delta)=>sum+delta,0),steps});
  if(session.game.verdict) void finishDecidedTurn();
  return true;
}
const applyRotation=localDelta=>applyRotations([localDelta]);

function announce(message) {
  if(mode!=='play')return;
  app.querySelector('#selection-label').textContent=message;
  const status = app.querySelector('.wheel-status');
  if(status?.dataset?.wheelRule && status.dataset.wheelRule !== 'none') app.querySelector('#restriction-label').textContent=message;
  else app.querySelector('#play-message').textContent=message;
}

function selectWheel(id, focus = false) {
  if(mode!=='play')return false;
  if(surfacePress?.kind==='pointer')return false;
  if(session.game.engaged && session.game.engaged!==id){announce(`Continue sur la roue ${session.game.engaged}.`);return false;}
  if(!allowedWheels(session.game).includes(id)){announce(`Roue ${id} indisponible pour ce tour.`);return false;}
  if(selected===id){
    sound.unlock();
    if(focus)app.querySelector('#rotation-readout').focus({preventScroll:true});
    return true;
  }
  alignmentFeedback.stop();
  selected=id;session.game.selectedWheel=id;
  refreshPlay();persist({type:'select',wheel:id});
  sound.unlock();
  if(focus)app.querySelector('#rotation-readout').focus({preventScroll:true});
  return true;
}

function selectedCenterOnScreen() {
  const svg=app.querySelector('.game-board');
  const matrix=svg?.getScreenCTM();
  const center=wheelCenter(selected,session.game.active);
  if(!matrix||!center)return null;
  const point=svg.createSVGPoint();point.x=center.x;point.y=center.y;
  return point.matrixTransform(matrix);
}

function wheelAtScreenPoint(event) {
  const svg = app.querySelector('.game-board');
  const matrix = svg?.getScreenCTM();
  if (!matrix) return null;
  const scale = Math.hypot(matrix.a, matrix.b);
  const point = svg.createSVGPoint();
  const wheels = [1,2,3,4,5].map(id => {
    const center = wheelCenter(id,session.game.active);
    point.x = center.x; point.y = center.y;
    const screen = point.matrixTransform(matrix);
    return {id,x:screen.x,y:screen.y,radius:center.radius * scale};
  });
  return wheelAtPoint({x:event.clientX,y:event.clientY},wheels);
}

function flushWheelGesture(press=surfacePress) {
  if(press?.kind!=='pointer'||mode!=='play')return;
  press.frame=0;
  const deltas=press.deltas.splice(0);
  if(deltas.length)applyRotations(deltas,true,press.guide,press.passageFeedback);
}

function queueWheelGesture(event) {
  const press=surfacePress;
  if(mode!=='play'||press?.kind!=='pointer'||press.source!==event.pointerId)return;
  const coalesced=event.getCoalescedEvents?.();
  for(const point of coalesced?.length?coalesced:[event]){
    const delta=advanceWheelGesture(press.gesture,{x:point.clientX,y:point.clientY});
    if(delta)press.deltas.push(delta);
  }
  if(press.deltas.length&&!press.frame)press.frame=requestAnimationFrame(()=>{
    if(surfacePress===press)flushWheelGesture(press);
  });
}

function finishSurfacePress(source = null, commit = false) {
  if(!surfacePress || (source!==null && source!==surfacePress.source))return;
  const previous=surfacePress;surfacePress=null;
  if(!commit)alignmentFeedback.stop();
  if(previous.frame)cancelAnimationFrame(previous.frame);
  if(commit&&mode==='play'){
    if(previous.kind==='pointer') {
      flushWheelGesture(previous);
      const seating = finishRotationGuide(previous.guide);
      if(seating)applyRotations([seating*(session.game.active===0?1:-1)],true,null,previous.passageFeedback);
    }
    else if(!previous.held)applyRotation(previous.direction*ROTATION_STEP);
  }
  sound.resetTurn();
  if(typeof previous.source==='number'&&app.hasPointerCapture(previous.source)){
    try{app.releasePointerCapture(previous.source);}catch{/* Pointer already gone. */}
  }
  if(mode==='play')updatePlayUI();
}

function beginSurfaceRotation(direction, source) {
  if(!selected||surfacePress||mode!=='play')return;
  sound.resetTurn();
  const started=performance.now();
  surfacePress={kind:'keyboard',source,direction,next:started+HOLD_DELAY,held:false,frame:0};
  sound.unlock();
  updatePlayUI();
  const frame=now=>{
    if(!surfacePress||mode!=='play')return;
    if(now>=surfacePress.next){
      surfacePress.held=true;
      surfacePress.next=now+REPEAT_INTERVAL;
      applyRotation(surfacePress.direction*ROTATION_STEP);
    }
    if(surfacePress)surfacePress.frame=requestAnimationFrame(frame);
  };
  if(surfacePress)surfacePress.frame=requestAnimationFrame(frame);
}

app.addEventListener('pointerdown',event=>{
  if(mode!=='play')return;
  if(contacts.size>1||!event.isPrimary){finishSurfacePress();return;}
  if(event.button!==0||event.target.closest('button,a,input,select,textarea,[data-action]'))return;
  if(surfacePress)return;
  const wheelId=wheelAtScreenPoint(event);
  if(!wheelId)return;
  event.preventDefault();
  if(!selectWheel(wheelId))return;
  const center=selectedCenterOnScreen();
  if(!center)return;
  sound.resetTurn();
  surfacePress={kind:'pointer',source:event.pointerId,frame:0,deltas:[],
    guide:createRotationGuide(getView(session.game,session.game.active),selected),
    passageFeedback:createPassageFeedbackTracker(getView(session.game,session.game.active),selected),
    gesture:createWheelGesture({x:center.x,y:center.y},{x:event.clientX,y:event.clientY})};
  app.setPointerCapture(event.pointerId);
  updatePlayUI();
});
app.addEventListener('pointermove',event=>{
  if(surfacePress?.kind!=='pointer'||surfacePress.source!==event.pointerId)return;
  event.preventDefault();queueWheelGesture(event);
});
app.addEventListener('contextmenu',event=>{
  if(mode==='play'&&event.target.closest('.game-board'))event.preventDefault();
});
app.addEventListener('lostpointercapture',event=>finishSurfacePress(event.pointerId));
document.addEventListener('pointerup',event=>{
  queueWheelGesture(event);
  finishSurfacePress(event.pointerId,true);
  if(event.isTrusted && boardVisible() && !document.hidden) {
    sound.unlock();
    music.unlock();
  }
},true);
document.addEventListener('touchend',event=>{
  if(event.isTrusted && boardVisible() && !document.hidden) {
    sound.unlock();
    music.unlock();
  }
},{capture:true,passive:true});
document.addEventListener('pointercancel',event=>finishSurfacePress(event.pointerId),true);

function stopMotion(keepSound = false) {
  cancelSoundTest();
  cancelAITurn();
  finishSurfacePress();
  alignmentFeedback.stop();
  const board = app.querySelector('.board-wrap');
  cancelBoardMotion(board);
  if(!keepSound) sound.stop();
}

function cancelAITurn() {
  saveAIMovement('ai-interrupt');
  aiGeneration++;
  app.dataset.aiPhase = 'paused';
  ai.cancel();
  simulator.cancel();
  if(aiTimer !== null) clearTimeout(aiTimer);
  aiTimer = null;
  const wake = aiWake;
  aiWake = null;
  wake?.(false);
}

function saveAIMovement(type = 'ai-progress') {
  const dirty = aiDirtyGame;
  aiDirtyGame = null;
  if(dirty && session?.game === dirty) return persist({type,wheel:dirty.engaged});
  return saving;
}

function waitAIFrame(milliseconds, generation) {
  if(generation !== aiGeneration) return Promise.resolve(false);
  return new Promise(resolve => {
    aiWake = resolve;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      aiWake = null;
      resolve(generation === aiGeneration);
    }, milliseconds);
  });
}

async function waitForAI(milliseconds, generation, waitMotion = false) {
  const wait = createAIWait(milliseconds);
  let margin = createAIWait(120);
  let previous = performance.now();
  while(generation === aiGeneration) {
    if(aiSpeedProfile(aiSpeed).full) return true;
    const now = performance.now();
    const elapsed = now - previous;
    previous = now;
    advanceAIWait(wait,elapsed,aiSpeed);
    if(waitMotion && boardMotionRemaining(app.querySelector('.board-wrap')) > 0) margin = createAIWait(120);
    else advanceAIWait(margin,elapsed,aiSpeed);
    if(wait.done && (!waitMotion || margin.done)) return true;
    if(!await waitAIFrame(16,generation)) return false;
  }
  return false;
}

function renderSimulationProgress() {
  const series = seriesOf(session.game);
  mode = 'ai-simulation';
  app.dataset.aiPhase = 'simulation';
  app.innerHTML = `<section class="screen series-screen simulation-screen">${brand}<p class="eyebrow">SIMULATION SANS PLATEAU</p><h1 tabindex="-1">Les IA jouent.</h1><p class="simulation-count" aria-live="polite"></p><progress class="simulation-progress" max="${series.target}" value="${series.completed}" aria-label="Parties terminées"></progress><p class="simulation-round muted"></p><div class="simulation-scores">${seriesScore(series)}</div><p class="muted">Calcul à pleine vitesse, sans roues ni animations. Garde le jeu ouvert.</p><div class="actions"><button class="primary" data-action="ai-pause">Mettre la série en pause</button></div></section>`;
  updateSimulationProgress();
  focusFirst();
}

function updateSimulationProgress() {
  const series = seriesOf(session.game);
  app.querySelector('.simulation-count').textContent = `${series.completed} / ${series.target} parties terminées`;
  app.querySelector('.simulation-progress').value = series.completed;
  app.querySelector('.simulation-round').textContent = `Partie ${series.round} / ${series.target} · Tour ${session.game.turn}`;
  app.querySelector('.simulation-scores').innerHTML = seriesScore(series);
}

async function runHeadlessSimulation() {
  cancelAITurn();
  const generation = aiGeneration;
  const current = () => generation === aiGeneration && mode === 'ai-simulation'
    && headlessSeries() && !failed && !document.hidden && !landscape();
  renderSimulationProgress();
  let paintedAt = performance.now();
  while(current()) {
    const series = seriesOf(session.game);
    if(session.phase === 'revealed-result') {
      if(series.completed === series.target) { renderResult(); return; }
      const next = createNextSeriesGame(session.game);
      if(!next) { cancelAITurn(); renderAIReady('La simulation est en pause. Impossible de préparer la prochaine partie.'); return; }
      next.simulationMode = 'headless';
      session = newSession(next);
      await persist({type:'simulation-next',round:next.series.round});
      if(!current()) return;
    }
    const original = session;
    const result = await simulator.advance(original);
    if(!current() || session !== original) return;
    if(!result) { cancelAITurn(); renderAIReady('Le calcul a été interrompu. Tu peux reprendre la série.'); return; }
    // The worker owns a copy. Only a received checkpoint becomes authoritative;
    // a pause discards its unfinished calculation, never a committed result.
    session = result.session;
    selected = null;
    await persist({type:'simulation-progress',turns:result.turns});
    if(!current()) return;
    if(result.status === 'blocked') {
      cancelAITurn(); renderAIReady('Aucun coup valide n’a pu être calculé. La série est en pause, sans résultat ajouté.'); return;
    }
    if(session.phase === 'revealed-result' || performance.now()-paintedAt >= 250) {
      updateSimulationProgress();
      paintedAt = performance.now();
    }
    if(session.phase === 'revealed-result' && session.game.series.completed === session.game.series.target) {
      renderResult(); return;
    }
    // Keep Pause responsive even when a worker completes a whole short match.
    if(!await waitAIFrame(0,generation) || !current()) return;
  }
}

async function runAITurn() {
  cancelAITurn();
  const generation = aiGeneration;
  const game = session.game;
  const turn = game.turn;
  const active = game.active;
  const face = displayedFaceIndex(game);
  const current = () => generation === aiGeneration && session?.game === game
    && game.turn === turn && game.active === active && !document.hidden && !landscape()
    && !failed && mode === 'ai-play';
  selected = game.engaged ?? null;
  app.dataset.aiPhase = 'thinking';
  renderPlay(true);
  try {
    // The planner receives only its own face, never the authoritative game.
    const view = getView(game, active);
    const level = playerSettings(game.players[active]).level;
    const move = await ai.choose(view, level, rememberAIPosition(game, active, view, level));
    if(!current()) return;
    if(!move || !allowedWheels(game).includes(move.wheel)
      || !Number.isFinite(move.localDelta) || Math.abs(move.localDelta) < 1e-9) {
      cancelAITurn();
      renderAIReady('Le tour est en pause. Tu peux relancer l’IA.');
      return;
    }
    if(!await waitForAI(AI_THINK_MS, generation) || !current()) return;
    selected = move.wheel;
    game.selectedWheel = selected;
    app.dataset.aiPhase = 'selected';
    refreshPlay();
    await persist({type:'ai-select',wheel:selected});
    if(!current() || !await waitForAI(AI_SELECT_MS, generation) || !current()) return;
    const rotation = createAIRotation(move.localDelta);
    sound.resetTurn();
    let previous = performance.now();
    let lastSaved = previous;
    app.dataset.aiPhase = 'rotating';
    updatePlayUI();
    while(!rotation.done) {
      if(!await waitAIFrame(16, generation) || !current()) return;
      const time = performance.now();
      const profile = aiSpeedProfile(aiSpeed);
      const delta = profile.full ? completeAIRotation(rotation) : advanceAIRotation(rotation, time - previous, profile.rate);
      previous = time;
      if(Math.abs(delta) < 1e-12) continue;
      const before = displayedView();
      const firstNewEvent = game.events.length;
      if(!rotate(game, selected, delta * (active === 0 ? 1 : -1), { stopOnVerdict: true })) {
        cancelAITurn();renderAIReady();return;
      }
      aiDirtyGame = game;
      const newBatches = game.events.slice(firstNewEvent);
      const transfers = visibleTransfers(newBatches, face);
      if(!profile.full) sound.turn(Math.abs(delta));
      if(transfers.length) app.dataset.aiPhase = 'falling';
      refreshPlay(before, transfers, true);
      soundOpponentFalls(newBatches, face);
      if(game.verdict) { await finishDecidedTurn(); return; }
      if(time - lastSaved >= 150 || rotation.done || transfers.length) {
        await saveAIMovement();
        if(!current()) return;
        lastSaved = performance.now();
      }
      // Only displayed falls add a presentation pause. The requested anonymous
      // opponent sound never changes the timing or progression of an AI turn.
      if(transfers.length) {
        sound.resetTurn();
        if(!await waitForAI(300,generation,true) || !current()) return;
        app.dataset.aiPhase = 'rotating';
        updatePlayUI();
      }
      // Exclude fall pauses and storage time; delayed frames have no catch-up.
      previous = performance.now();
    }
    await saveAIMovement('ai-rotation');
    if(!current()) return;
    app.dataset.aiPhase = 'settling';
    updatePlayUI();
    if(!await waitForAI(AI_SETTLE_MS,generation,true) || !current()) return;
    // Full still yields between turns, keeping the persistent speed and pause
    // controls responsive rather than running an uninterrupted simulation.
    if(aiSpeedProfile(aiSpeed).full && (!await waitAIFrame(32,generation) || !current())) return;
    await finishTurn();
  } catch {
    if(current()) { cancelAITurn();renderAIReady('Le tour est en pause. Tu peux relancer l’IA.'); }
  }
}

async function finishDecidedTurn() {
  if(!closeDecidedTurn(session)) return;
  const original = session;
  const generation = aiGeneration;
  const board = app.querySelector('.board-wrap');
  const current = () => mode === 'transition' && original === session && generation === aiGeneration
    && !failed && !document.hidden && !landscape();
  lockBoardForTransition();
  finishSurfacePress();
  selected = null;
  session.game.selectedWheel = null;
  aiDirtyGame = null;
  const saved = persist({type:'end-turn'});
  while(current() && boardMotionRemaining(board) > 0) {
    if(!await waitAIFrame(16,generation)) return;
  }
  await saved;
  if(!current()) return;
  finishBoardMotion(board);
  await confirmReveal({keepSound:true});
}

async function finishTurn() {
  const original = session;
  stopMotion();
  const generation = aiGeneration;
  mode = 'transition';
  if(mixedGame()) lockBoardForTransition();
  // Shared-phone games remove the private face before any save or next turn.
  else app.innerHTML = '<section class="screen handoff" aria-label="Plateau masqué"></section>';
  if(!transmit(session)) return renderMask();
  selected = null;
  session.game.selectedWheel = null;
  await persist({type:'end-turn'});
  if(failed || mode !== 'transition' || generation !== aiGeneration || original !== session) return;
  if(document.hidden || landscape()) return renderMask();
  if(mixedGame() || isAIPlayer(session.game, session.game.active)) await confirmReveal();
  else renderMask();
}

function playRevealedResultSound() {
  if(mode !== 'result') return false;
  const kind = getResultSound(session, {
    hidden: document.hidden,
    full: hasAI() && aiSpeedProfile(aiSpeed).full,
  });
  return kind ? sound.result(kind) : false;
}

function renderResult() {
  const series = seriesOf(session.game);
  if(series && series.completed === series.target) return renderSeriesSummary(series);
  const verdict=session.game.verdict;
  if(!verdict)return renderMask();
  mode='result';
  const draw=verdict.winner===null;
  const winner=draw?null:session.game.players[verdict.winner];
  const reason=verdict.reason==='order'?'Un jeton est sorti hors de l’ordre attendu.':verdict.reason==='draw'?'Deux événements décisifs simultanés désignent des gagnants différents.': `Les ${tokenTotal(session.game.geometryVersion)} jetons sont sortis dans le bon ordre de leur série.`;
  const emblem = `<div class="avatar" aria-hidden="true">${draw?'=':symbol(winner.symbol)}</div>`;
  app.innerHTML=`<section class="screen result">${brand}<p class="eyebrow">FIN DE PARTIE</p>${emblem}<h1 tabindex="-1">${draw?'Égalité !':`${escape(winner.name)} gagne !`}</h1>${setCaption()}<p>${reason}</p><div class="actions"><button class="primary" data-action="rematch">Revanche</button><button class="secondary" data-action="statistics">Statistiques</button><button class="secondary" data-action="home">Accueil</button></div></section>`;
  focusFirst();
}


function startingProtocolInfo(series) {
  const config = normalizeStartConfig(session.game.startConfig);
  if(config?.mode === MIROIR50_START_MODE) return setCaption() + '<p class="starting-protocol muted">50 positions fixes · départs complémentaires.</p>';
  if(config?.mode === ORIGINAL_START_MODE)return setCaption() + '<p class="starting-protocol muted">Repères d’origine estimés · même position répétée.</p>';
  const positions = Math.ceil(series.completed / 2);
  return setCaption() + `<p class="starting-protocol muted">${config?.mode === 'varied' ? `Départs variés · ${positions} / ${Math.ceil(series.target/2)} positions jouées<br>Code des départs : ${config.seed}` : 'Départs classiques · même position répétée.'}</p>`;
}

function seriesScore(series) {
  const percent = value => series.completed ? new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(value/series.completed*100) : '0';
  const average = series.completed ? new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(series.totalTurns/series.completed) : '—';
  return `<div class="series-score">${session.game.players.map((player,index) => `<article><h2>${escape(player.name)}</h2><p>IA · ${levelLabel(playerSettings(player).level)}</p><strong>${series.wins[index]}</strong><span>victoire${series.wins[index]===1 ? '' : 's'} · ${percent(series.wins[index])} %</span></article>`).join('')}</div><dl class="series-totals"><div><dt>Égalités</dt><dd>${series.draws}</dd></div><div><dt>Tours en moyenne</dt><dd>${average}</dd></div></dl>${startingProtocolInfo(series)}`;
}

function renderSeriesSummary(series) {
  mode = 'result';
  const winner = series.wins[0] === series.wins[1] ? null : series.wins[0] > series.wins[1] ? 0 : 1;
  const starterSummary = series.starterDraws === undefined ? 'Le premier joueur a alterné à chaque partie.' : 'Le premier joueur a été tiré au sort à chaque partie.';
  app.innerHTML = `<section class="screen series-screen series-summary">${brand}<p class="eyebrow">SÉRIE TERMINÉE</p><h1 tabindex="-1">Bilan des confrontations</h1><p class="series-completed">${series.completed} / ${series.target} parties terminées</p><p>${winner === null ? 'Les deux IA ont autant de victoires.' : `${escape(session.game.players[winner].name)} remporte la série.`}</p>${seriesScore(series)}<p class="muted">${starterSummary} Les résultats ont aussi été ajoutés aux statistiques générales.</p><div class="actions"><button class="primary" data-action="rematch">Nouvelle série</button><button class="secondary" data-action="statistics">Statistiques</button><button class="secondary" data-action="home">Accueil</button></div></section>`;
  focusFirst();
}

async function runSeriesTransition() {
  cancelAITurn();
  const original = session;
  const game = original.game;
  const series = seriesOf(game);
  if(!series || series.completed >= series.target) return renderResult();
  const generation = aiGeneration;
  const current = () => session === original && session.game === game && generation === aiGeneration
    && mode === 'series-next' && !failed && !document.hidden && !landscape();
  mode = 'series-next';
  app.dataset.aiPhase = 'between-games';
  const winner = game.verdict.winner;
  app.innerHTML = `<section class="screen series-screen">${brand}<p class="eyebrow">RÉSULTAT DE LA PARTIE ${series.completed}</p><h1 tabindex="-1">${winner === null ? 'Égalité !' : `${escape(game.players[winner].name)} gagne !`}</h1><p>${series.completed} / ${series.target} parties terminées</p>${seriesScore(series)}<p>La partie ${series.completed+1} va commencer…</p>${speedSlot(false,true)}</section>`;
  if(!await waitForAI(1200,generation) || !current()) return;
  // Yield even in Full, so Pause can stop the series at a match boundary.
  if(!await waitAIFrame(32,generation) || !current()) return;
  const next = createNextSeriesGame(game);
  if(!next) return renderResult();
  session = newSession(next);
  const created = session;
  selected = null;
  mode = 'revealing';
  await persist({type:'series-next',round:next.series.round});
  if(failed || session !== created || generation !== aiGeneration || mode !== 'revealing') return;
  if(document.hidden || landscape()) return renderMask();
  await confirmReveal();
}

function renderRules() {
  app.querySelector('[data-rules-preview]')?.rulesPreviewCleanup?.();
  mode='rules';
  const count = session && !incompatibleSavedGame ? tokenTotal(session.game.geometryVersion) : tokenCountPreference;
  const geometryVersion = getGameSet('reference', count).geometryVersion;
  const order = session && !incompatibleSavedGame ? tokenOrderMode(session.game) : tokenOrderPreference;
  app.innerHTML=`<section class="screen rules">${brand}<p class="eyebrow">LES RÈGLES</p><h1>Fais-les tomber.<br>Dans le bon ordre.</h1>
    ${rulesPreviewMarkup({geometryVersion})}
    <ol><li>${count === 5 ? 'Chacun possède cinq pions : une série de 1 à 5 dans une seule glissière.' : 'Chacun possède dix pions : une série de 1 à 5 à gauche et une autre à droite, distinguées par leur couleur et leur symbole.'}</li><li>À ton tour, choisis une roue et tourne-la lentement. Les deux faces bougent ensemble.</li><li>Tu peux t’arrêter, reprendre et changer de sens sur cette même roue.</li><li>La dernière roue jouée par l’adversaire est interdite. Exception : ton dernier pion est encore dans la roue 5.</li><li>Pour gagner, sors les ${count === 5 ? 'cinq' : 'dix'} pions en respectant l’ordre de 1 à 5 ${count === 5 ? 'de ta série.' : 'dans chaque série. Tu peux alterner les deux séries.'} Une sortie hors ordre fait perdre son propriétaire.</li><li>Contre une IA, appuie sur « Terminer mon tour » et garde le téléphone. À deux humains, appuie sur « Terminer et masquer », puis donne le téléphone au joueur indiqué. Il appuie une seule fois sur le bouton à son prénom pour afficher son plateau.</li></ol>
    <p>Les roues et leur position de départ reprennent les deux faces du jeu original photographié. ${order === 'shuffled' ? 'Le départ est mélangé, avec la même combinaison de numéros sur les deux faces. Il faut toujours les faire sortir de 1 à 5 dans chaque série.' : 'Les pions commencent dans l’ordre de 1 à 5.'} Dans Options, choisis une ou deux glissières et un départ dans l’ordre ou mélangé pour les nouvelles parties. Une reprise ou une revanche garde son format et son mélange initial. Le premier joueur est tiré au sort, y compris en revanche.</p>
    <p>Pose le doigt sur une roue, maintiens-le et fais-le glisser autour de son centre. La roue suit ton mouvement dans les deux sens. Approche un passage : le guidage centre l’ouverture et le repère devient doré. Poursuis ton geste pour dépasser ce cran. Relâche pour t’arrêter. Si tu touches le moyeu, éloigne d’abord le doigt du centre. Au clavier, sélectionne une roue avec Entrée ou Espace, puis utilise les flèches gauche et droite.</p>
    <p>Un jeton passe quand les deux ouvertures sont bien face à face dans l’axe du passage et que la réception est libre. Si la réception est fermée, prépare cette roue lors d’un autre tour. Les petits repères fixes indiquent les passages.</p>
    <p>En bas du plateau, les jetons déjà arrivés de l’autre joueur apparaissent en transparence, avec son compteur. Ses jetons encore en jeu restent sur sa propre face.</p>
    <p>Choisis Humain ou IA pour chaque joueur. Pour un humain, reprends un nom enregistré ou crée-en un nouveau. Pour une IA, choisis son niveau : Facile, Normal, Difficile ou Expert. Les quatre niveaux suivent les mêmes règles et ne voient que leur propre face ; leur capacité à comparer et préparer les coups augmente avec le niveau. Contre une IA, ton plateau reste affiché pendant ses rotations. Pour regarder une partie entre deux IA, choisis IA pour chacun des joueurs. La vitesse peut être modifiée pendant la partie.</p>
    <p>Le bouton haut-parleur active ou coupe les sons. Dans Options, règle séparément les sons du jeu et la musique. Le bruit de rotation se rapproche quand la roue tourne plus vite. Le clic net signale seulement deux ouvertures de ta face suffisamment alignées pendant ton tour ; tu entends aussi les roues et les chutes adverses. Un halo et, si disponible, une brève vibration accompagnent l’alignement. Une mélodie accompagne la victoire ou la défaite au dévoilement du résultat. Si aucun son ne sort, ouvre « Son : aide et test » dans les options. Sur les anciens iPhone, désactive aussi le mode silencieux et monte le volume multimédia. La vitesse Full reste silencieuse.</p>
    <p>Dès qu’une chute décide de la victoire, de la défaite ou de l’égalité, la roue s’arrête et le résultat s’affiche après l’animation visible, sans attendre la validation du tour.</p>
    <p class="muted">Cette adaptation reconstitue le calage et le départ à partir des deux photos du même jeu. Les mesures restent estimées. Les sorties simultanées doivent former les prochains numéros consécutifs de chaque série ; si elles désignent des gagnants différents, la partie est nulle.</p>
    <button class="primary" data-action="home">J’ai compris</button></section>`;
  const preview = app.querySelector('[data-rules-preview]');
  if(preview) preview.rulesPreviewCleanup = setupRulesPreview(preview);
}

async function confirmReveal({keepSound = false} = {}) {
  stopMotion(keepSound);
  sound.unlock();
  const original = session;
  const generation = aiGeneration;
  if(session.phase === 'open' && !headlessSeries()) closeDecidedTurn(session);
  const freshResult = session.phase === 'passed';
  // Ne jamais restaurer la permission après une interruption pendant l’écriture.
  const target=acceptReveal(session);
  if(target==='result') recordSeriesResult(session);
  mode='revealing';
  await persist({type:'reveal',target});
  if(failed||mode!=='revealing'||original!==session||generation!==aiGeneration)return;
  if(document.hidden||landscape())return renderMask();
  if(headlessSeries() && !(target === 'result' && session.game.series.completed === session.game.series.target)) {
    const task = runHeadlessSimulation();
    const launchedGeneration = aiGeneration;
    void task.catch(() => {
      if(aiGeneration !== launchedGeneration || mode !== 'ai-simulation' || failed) return;
      cancelAITurn(); renderAIReady('La simulation est en pause. Tu peux la reprendre.');
    });
    return;
  }
  if(target==='result') {
    const series = seriesOf(session.game);
    if(series && series.completed < series.target) await runSeriesTransition();
    else {
      renderResult();
      if(freshResult) playRevealedResultSound();
    }
  } else if(isAIPlayer(session.game, session.game.active)) {
    const game = session.game;
    const task = runAITurn();
    const launchedGeneration = aiGeneration;
    // Release previous turns and games instead of retaining an async call chain
    // for the whole series. The next AI turn owns its cancellation guards.
    void task.catch(() => {
      if(session !== original || session.game !== game || aiGeneration !== launchedGeneration
        || mode !== 'ai-play' || failed || document.hidden || landscape()) return;
      cancelAITurn();
      renderAIReady('La simulation est en pause. Tu peux la reprendre.');
    });
  } else renderPlay();
}

function interrupt() {
  if(mode === 'sound-help') {
    cancelSoundTest();
    sound.stop();
    const status = app.querySelector('#sound-test-status');
    if(status) status.textContent = 'Test interrompu. Appuie sur le bouton pour réessayer.';
    return;
  }
  if(!session||!['play','handoff','revealing','result','landscape','ai-ready','ai-running','ai-play','transition','series-next','ai-simulation'].includes(mode))return;
  // Releases can occur outside the window. Forget physical contact bookkeeping,
  // then require a fresh activation after the full masked arming delay.
  contacts.clear();keys.clear();blockers.clear();
  renderMask();
}

document.addEventListener('pointerdown',event=>{
  contacts.add(event.pointerId);
  if(contacts.size>1)finishSurfacePress();
  if(stageReady())pointerStage=mode;
},true);
document.addEventListener('pointerup',event=>{contacts.delete(event.pointerId);blockers.delete(event.pointerId);},true);
document.addEventListener('pointercancel',event=>{contacts.delete(event.pointerId);blockers.delete(event.pointerId);},true);
document.addEventListener('keydown',event=>{
  if(['Enter',' '].includes(event.key)&&event.repeat){event.preventDefault();return;}
  if(!event.repeat&&stageReady())keyboardStage=mode;
  keys.add(`key:${event.code}`);
},true);
document.addEventListener('keyup',event=>{keys.delete(`key:${event.code}`);blockers.delete(`key:${event.code}`);},true);

app.addEventListener('click',async event=>{
  const wheel=event.target.closest('[data-wheel]');
  if(wheel&&mode==='play'){
    // Pointer contacts are handled on the stable surface. Virtual clicks select.
    if(event.detail===0)selectWheel(Number(wheel.dataset.wheel),true);
    return;
  }
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(!action)return;
  if(['identify','ai-start','statistics-reset-confirm'].includes(action)&&!activationAllowed(event))return;
  switch(action){
    case 'new':prepare(Boolean(session));break;
    case 'home':stopMotion();renderHome();break;
    case 'rules':renderRules();break;
    case 'options':renderOptions();break;
    case 'share-app':if(['home','options'].includes(mode))renderAppShare();break;
    case 'share-send':await performAppShare();break;
    case 'share-copy':await performAppShare(true);break;
    case 'sound-help':if(['home','options'].includes(mode))renderSoundHelp();break;
    case 'sound-test':await testSound();break;
    case 'statistics':if(['home','options','result'].includes(mode))await renderStatistics();break;
    case 'statistics-retry':if(mode==='statistics')await renderStatistics('',true);break;
    case 'statistics-back':
      if(mode!=='statistics')break;
      if(statisticsReturn==='result'&&session?.phase==='revealed-result')renderResult();else if(statisticsReturn==='options')renderOptions();else renderHome();
      break;
    case 'statistics-reset':if(mode==='statistics')confirmStatisticsReset();break;
    case 'statistics-cancel':if(mode==='statistics-reset')await renderStatistics('',true);break;
    case 'statistics-reset-confirm':await clearStatistics();break;
    case 'resume':if(!incompatibleSavedGame)renderMask();break;
    case 'identify':
    case 'ai-start':
      if(mode !== (action === 'identify' ? 'handoff' : 'ai-ready')) break;
      if(event.isTrusted) music.unlock();
      sound.unlock();
      await confirmReveal();
      break;
    case 'ai-pause':interrupt();break;
    case 'pause':interrupt();break;
    case 'sound':
      if(!sound.available) break;
      sound.setEnabled(!sound.enabled);
      try{localStorage.setItem(SOUND_PREFERENCE_KEY,sound.enabled?'on':'off');}catch{/* Optional preference. */}
      if(sound.enabled)sound.confirmEnabled();
      event.target.closest('button').setAttribute('aria-label',sound.enabled?'Couper les sons du jeu':'Activer les sons du jeu');
      event.target.closest('button').setAttribute('aria-pressed',String(sound.enabled));
      event.target.closest('button').innerHTML=soundIcon();
      break;
    case 'end':
      if(mode!=='play'||surfacePress||contacts.size||!session.game.engaged)return;
      await finishTurn();
      break;
    case 'rematch':prepare(true,true);break;
    case 'reload':location.reload();break;
    case 'install':
      if(deferredInstall){await deferredInstall.prompt();deferredInstall=null;}
      else {
        mode='install';
        app.innerHTML=`<section class="screen rules">${brand}<h1>Le jeu, à portée de main.</h1><p>Sur iPhone : ouvre cette adresse dans Safari, touche Partager puis « Sur l’écran d’accueil ».</p><p>Sur Android : utilise le menu du navigateur puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p><p>Attends l’indication « Prêt hors ligne » avant de couper la connexion. L’installation est facultative pour jouer.</p><button class="primary" data-action="options">Retour aux options</button></section>`;
      }break;
    case 'update':
      if(mode!=='home')return;
      if(session&&!incompatibleSavedGame&&session.phase!=='revealed-result'){mode='update-info';app.innerHTML=`<section class="screen rules">${brand}<h1>Mise à jour disponible</h1><p>Termine la partie en cours avant de mettre à jour le jeu. Ta sauvegarde reste sur cet appareil.</p><button class="primary" data-action="home">Retour</button></section>`;return;}
      registration?.waiting?.postMessage({type:'ACTIVATE_UPDATE'});break;
  }
});

app.addEventListener('keydown',event=>{
  if(event.isTrusted && boardVisible() && !document.hidden) music.unlock();
  if(mode!=='play')return;
  if(event.target.closest('input,select,textarea,[contenteditable]'))return;
  const wheel=event.target.closest('[data-wheel]');
  if(wheel&&['Enter',' '].includes(event.key)){
    event.preventDefault();if(!event.repeat)selectWheel(Number(wheel.dataset.wheel),true);return;
  }
  if(!['ArrowLeft','ArrowRight'].includes(event.key)||event.altKey||event.metaKey||event.ctrlKey||event.target.closest('button,[data-action]'))return;
  event.preventDefault();
  if(!event.repeat&&!surfacePress)beginSurfaceRotation(event.key==='ArrowLeft'?-1:1,`key:${event.code}`);
});
document.addEventListener('keyup',event=>finishSurfacePress(`key:${event.code}`,true),true);
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();});
window.addEventListener('blur',interrupt);
window.addEventListener('pagehide',interrupt);
window.addEventListener('popstate',interrupt);
window.addEventListener('pageshow',event=>{if(event.persisted)interrupt();});
window.addEventListener('resize',()=>{
  if(surfacePress?.kind==='pointer')finishSurfacePress();
  if(landscape()&&session)interrupt();
  else if(mode==='landscape')renderMask();
});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstall=event;});

async function cacheStatus() {
  const worker=navigator.serviceWorker.controller||registration?.active;
  if(!worker)return;
  const channel=new MessageChannel();
  channel.port1.onmessage=event=>{
    cacheReady=event.data?.ready===true;
    const status=document.querySelector('#install-status');
    if(status)status.textContent=offlineStatus();
    channel.port1.close();
  };
  worker.postMessage({type:'CACHE_STATUS'},[channel.port2]);
}

async function setupPWA() {
  if(!('serviceWorker' in navigator))return;
  try{
    registration=await navigator.serviceWorker.register('./sw.js',{scope:'./'});
    updateAvailable=Boolean(registration.waiting&&navigator.serviceWorker.controller);
    registration.addEventListener('updatefound',()=>{
      registration.installing?.addEventListener('statechange',()=>{
        if(registration.waiting&&navigator.serviceWorker.controller){updateAvailable=true;if(mode==='home')renderHome();}
        cacheStatus();
      });
    });
    await navigator.serviceWorker.ready;
    await cacheStatus();
    navigator.serviceWorker.addEventListener('controllerchange',()=>{cacheStatus();});
    navigator.serviceWorker.addEventListener('message',event=>{
      if(mode!=='home')return;
      const status=app.querySelector('#install-status');
      if(!status)return;
      if(event.data?.type==='UPDATE_BLOCKED')status.textContent='Ferme les autres fenêtres du jeu, puis réessaie la mise à jour.';
      if(event.data?.type==='UPDATE_ACCEPTED')status.textContent='Mise à jour préparée. Ferme puis rouvre le jeu pour l’utiliser.';
    });
  }catch{const status=document.querySelector('#install-status');if(status)status.textContent='Hors ligne indisponible pour le moment';}
}

async function boot() {
  try{
    session=await loadGame();storageReady=true;
    if(session&&session.game.schemaVersion!==1)throw new Error('Version de sauvegarde incompatible');
    // Never reinterpret a saved match with a different physical mechanism.
    // Keep its stored snapshot untouched until a new match is explicitly begun.
    incompatibleSavedGame = Boolean(session && (
      ![GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION].includes(session.game.geometryVersion) || (session.game.gameMode !== undefined && session.game.gameMode !== 'classic')
      || session.game.series !== undefined || ![5,10].includes(tokenTotal(session.game.geometryVersion))
      || !isValidStartingTokens(session.game)
      || normalizeStartConfig(session.game.startConfig)?.mode !== ORIGINAL_START_MODE
    ));
    const identified = session && !incompatibleSavedGame && await ensureLegacyStatisticsIdentity(session.game);
    if(session && !incompatibleSavedGame) app.dataset.geometryVersion = session.game.geometryVersion;
    if(!hasStoredHumanRoster()) {
      if(!session?.game.gameMode || session.game.gameMode === 'classic') {
        humanRoster = mergeHumanNames(humanRoster, session?.game.players.filter(p => playerSettings(p).controller === 'human').map(p => p.name) ?? []);
      }
      try {
        const statistics = await loadStatistics();
        humanRoster = mergeHumanNames(humanRoster, statistics.profiles.filter(profile => profile.controller === 'human').map(profile => profile.name));
      } catch { /* Recovering optional saved names must not prevent playing. */ }
      humanRoster = rememberHumanNames(humanRoster, [null, null]);
    }
    if(session && !incompatibleSavedGame)renderMask();else renderHome();
    if(identified)await persist({type:'statistics-identity'});
    setupPWA();
  }catch(error){failStorage(error);}
}
boot();
