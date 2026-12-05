import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { createGame, rotate } from '../src/engine.js';
import { GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, REFERENCE_FIVE_GEOMETRY_VERSION, PREVIOUS_GEOMETRY_VERSION } from '../src/geometry.js';
import { newSession } from '../src/flow.js';
import { AI_LEVELS } from '../src/ai.js';
import { configurePlayers, playerSettings, singleHumanIndex } from '../src/players.js';
import { createSeries, seriesOf, seriesGameId, parseSeriesCount } from '../src/series.js';
import { configureStartingPosition, normalizeStartConfig, ORIGINAL_START_MODE,
  ORIGINAL_START_ANGLES, startingAnglesFor, MIROIR50_START_MODE, randomMiroir50Seed,
  miroir50RematchSeed, miroir50ScheduleEntry } from '../src/starting-position.js';
import { GAME_SETS, getGameSet, gameSetIdForGeometry } from '../src/game-sets.js';
import { loadHumanRoster, normalizeHumanName, mergeHumanNames, rememberHumanNames, removeHumanName } from '../src/player-roster.js';
import { TOKEN_ORDERS, configureStartingTokens, tokenOrderMode, isValidStartingTokens } from '../src/starting-tokens.js';
import { tokenTotal } from '../src/tokens.js';

const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
function between(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, `App setup boundary remains available: ${start}`);
  return source.slice(first, last);
}
const setup = between('const originalFormatLabel =', '\nconst setCaption')
  + between('function prepare(', '\nconst phoneIcon =')
  + between('function ensureStatisticsIdentity(', '\nasync function ensureLegacyStatisticsIdentity(')
  + between("app.addEventListener('click',async event=>{", "\napp.addEventListener('keydown'");

// Read defaults from the actual rendered controls. Submitting then executes the
// production callback with the real mechanical configuration and session APIs.
function formDefaults(html) {
  const values = new Map();
  for (const [, attributes] of html.matchAll(/<input\b([^>]*)>/g)) {
    const name = attributes.match(/\bname="([^"]+)"/)?.[1];
    if (name) values.set(name, attributes.match(/\bvalue="([^"]*)"/)?.[1] ?? '');
  }
  for (const [, attributes, content] of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const name = attributes.match(/\bname="([^"]+)"/)?.[1];
    const options = [...content.matchAll(/<option\b([^>]*)>/g)];
    const choice = options.find(([, attrs]) => /\bselected\b/.test(attrs)) ?? options[0];
    if (name && choice) values.set(name, choice[1].match(/\bvalue="([^"]*)"/)?.[1] ?? '');
  }
  return values;
}

function harness(saved = null, options = {}) {
  const listeners = new Map();
  const formListeners = new Map();
  const calls = [];
  const saves = [];
  const tokenSeedDraws = [];
  const preferences = options.preferences ?? new Map();
  const storage = { getItem: name => preferences.get(name) ?? null, setItem: (name, value) => preferences.set(name, value) };
  // Mechanical setup tests begin with two already known humans. This is input
  // fixture state, never a production-name fallback or a submit-time override.
  // Explicit empty/stored rosters remain empty, just as a completed deletion.
  const legacyHumans = saved?.game.players.filter(p => playerSettings(p).controller === 'human').map(p => p.name) ?? [];
  const fixtureRoster = options.humanRoster ?? (preferences.has('ddc-human-roster') ? loadHumanRoster(storage)
    : mergeHumanNames(rememberHumanNames(loadHumanRoster(null), ['Camille', 'Léa'], null), legacyHumans));
  const form = { addEventListener: (name, callback) => formListeners.set(name, callback) };
  const countField = { value: '10', addEventListener() {}, setCustomValidity() {}, reportValidity() {} };
  const app = {
    innerHTML: '', dataset: {},
    addEventListener: (name, callback) => listeners.set(name, callback),
    querySelectorAll: () => [],
    querySelector: selector => selector === '#setup' ? form : selector === '[name="series-count"]' ? countField : null,
  };
  let overrides = {};
  let masks = 0;
  const context = vm.createContext({
    app, session: saved, mode: 'home', incompatibleSavedGame: options.incompatibleSavedGame ?? false, storageReady: options.storageReady ?? true, failed: options.failed ?? false,
    GEOMETRY_VERSION, ORIGINAL_FIVE_GEOMETRY_VERSION, ORIGINAL_START_MODE, ORIGINAL_START_ANGLES, AI_LEVELS,
    GAME_SETS, getGameSet, gameSetIdForGeometry, MIROIR50_START_MODE, randomMiroir50Seed, miroir50RematchSeed,
    gameSetPreference: options.setPreference ?? 'reference',
    gameStartPreference: options.gameStartPreference ?? ORIGINAL_START_MODE,
    tokenOrderPreference: options.tokenOrderPreference ?? 'ordered',
    tokenCountPreference: options.tokenCountPreference ?? 10, tokenTotal,
    TOKEN_ORDERS, configureStartingTokens, tokenOrderMode, isValidStartingTokens,
    humanRoster: fixtureRoster,
    normalizeHumanName, mergeHumanNames,
    rememberHumanNames: (roster, names, suppliedStorage = storage) => rememberHumanNames(roster, names, suppliedStorage),
    removeHumanName: (roster, name, suppliedStorage = storage) => removeHumanName(roster, name, suppliedStorage),
    seriesCountPreference: 10, simulationModePreference: 'headless', startModePreference: options.preference ?? 'varied',
    aiGeneration: 0, selected: null, document: { hidden: false }, brand: '<div>CASCADO</div>',
    createGame, configurePlayers, playerSettings, newSession,
    normalizeStartConfig, createSeries, seriesOf, seriesGameId, parseSeriesCount,
    configureStartingPosition(game, config, round) {
      calls.push({ game, config: { ...config }, round });
      return configureStartingPosition(game, config, round);
    },
    crypto: {
      getRandomValues(array) {
        if (array.BYTES_PER_ELEMENT === 1) {
          for (let index = 0; index < array.length; index++) array[index] = options.starterDraws?.[index] ?? 0;
        } else { array[0] = options.tokenSeeds?.[tokenSeedDraws.length] ?? 42; tokenSeedDraws.push(array[0]); }
        return array;
      },
      randomUUID: () => 'setup-test-game',
    },
    FormData: class {
      constructor(target) {
        assert.equal(target, form);
        this.values = formDefaults(app.innerHTML);
        for (const [name, value] of Object.entries(overrides)) this.values.set(name, String(value));
      }
      get(name) { return this.values.get(name) ?? null; }
    },
    localStorage: storage,
    escape: value => String(value), speedSlot: () => '', syncSpeedPanel() {},
    stopMotion() { context.aiGeneration++; },
    mixedGame: () => context.session && singleHumanIndex(context.session.game) !== null,
    landscape: () => false,
    renderPlay() { context.mode = 'play'; }, lockBoardForTransition() {},
    renderMask() { masks++; context.mode = 'handoff'; },
    renderHome() { context.mode = 'home'; app.innerHTML = '<div>Accueil</div>'; },
    sound: { unlock() {} },
    async persist(meta) { saves.push({ session: structuredClone(context.session), meta }); },
    confirmReveal: async () => { throw new Error('Setup must not disclose a masked board in this fixture'); },
  });
  vm.runInContext(setup, context, { filename: 'app-original-start-setup.js' });
  const prepare = vm.runInContext('prepare', context);
  return {
    context, app, calls, saves, preferences, prepare, tokenSeedDraws, masks: () => masks,
    defaults: () => formDefaults(app.innerHTML),
    async submit(values = {}) {
      overrides = values;
      await formListeners.get('submit')({ preventDefault() {}, currentTarget: form });
    },
    async click(action) {
      const button = { dataset: { action }, closest: selector => selector === '[data-action]' ? button : null };
      await listeners.get('click')({ target: button, detail: 0 });
    },
  };
}

function assertOriginal(game, starter = 0, count = 10, order = 'ordered') {
  assert.equal(game.geometryVersion, count === 5 ? ORIGINAL_FIVE_GEOMETRY_VERSION : GEOMETRY_VERSION);
  assert.equal(game.gameSetId, 'reference');
  assert.equal(tokenTotal(game.geometryVersion), count);
  assert.equal(game.startConfig.mode, ORIGINAL_START_MODE);
  assert.deepEqual(game.startingAngles, [...ORIGINAL_START_ANGLES]);
  assert.deepEqual(game.angles, [...ORIGINAL_START_ANGLES]);
  assert.equal(game.starter, starter);
  assert.equal(game.active, starter);
  assert.equal(tokenOrderMode(game), order);
  assert.equal(isValidStartingTokens(game), true);
  if(order === 'ordered') assert.equal(game.tokenStart, undefined);
  else { assert.equal(game.tokenStart.mode, 'shuffled'); assert.ok(Number.isInteger(game.tokenStart.seed)); }
  assert.equal(game.gameMode, undefined);
  assert.equal(game.series, undefined);
  assert.equal(game.simulationMode, undefined);
  for(const face of game.faces) {
    if(order === 'ordered') assert.deepEqual(face.queue, Array.from({length:count},(_,index)=>index+1));
    else for(let lane=0;lane<count;lane+=5) assert.deepEqual([...face.queue.slice(lane,lane+5)].sort((a,b)=>a-b),Array.from({length:5},(_,index)=>lane+index+1));
  }
  assert.deepEqual(game.faces[0].queue,game.faces[1].queue);
  assert.notEqual(game.faces[0].queue, game.faces[1].queue);
}

function sessionFor(mode = ORIGINAL_START_MODE, version = GEOMETRY_VERSION) {
  const game = configurePlayers(createGame(['Camille', 'Léa'], 0, version),
    [{ controller: 'human' }, { controller: 'human' }]);
  if (mode) configureStartingPosition(game, { mode, seed: 42 });
  game.starter = 0;
  return newSession(game);
}

test('a removed automatic shortcut neither replaces a save nor opens another setup', async () => {
  const saved = sessionFor(), before = structuredClone(saved);
  const h = harness(saved);
  for(const action of ['automatic']) {
    await h.click(action);
    assert.equal(h.context.mode, 'home');
    assert.equal(h.context.session, saved);
    assert.equal(h.app.innerHTML, '');
  }
  assert.deepEqual(saved, before);
  assert.equal(h.saves.length, 0);
});

test('setup has only player choices, four AI levels and no obsolete variant or series fields', () => {
  const h = harness(); h.prepare();
  assert.match(h.app.innerHTML, /Positionnement original/);
  for(const name of ['game-set','start-mode','token-order','token-count','game-mode','series-count','simulation-mode','starter']) {
    assert.equal(h.defaults().has(name), false, `${name} is not a setup control`);
  }
  assert.doesNotMatch(h.app.innerHTML, /Miroir 50|Duel automatique/);
  for(const seat of [1,2]) {
    const select = h.app.innerHTML.match(new RegExp(`<select name="level${seat}"[^>]*>([\\s\\S]*?)<\\/select>`))[1];
    assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]), ['easy','normal','hard','expert']);
  }
});

for(const set of ['reference','miroir-50']) for(const count of [5,10]) for(const order of ['ordered','shuffled'])
  for(const start of ['classic','varied',ORIGINAL_START_MODE]) {
    test(`original ${count}-token setup honors the format and uses ${order} order and ignores retired ${set}/${start} settings`, async () => {
      const preferences = new Map([['ddc-game-set',set],['ddc-token-count',String(count)],['ddc-token-order',order],['ddc-game-start-mode',start]]);
      const h = harness(null, { preferences, setPreference:set, tokenCountPreference:count, tokenOrderPreference:order,
        gameStartPreference:start, preference:start, starterDraws:[1] });
      h.prepare();
      await h.submit({'game-set':set,'token-count':count,'token-order':order,'start-mode':start,
        'game-mode':'legacy-mode', legacyFeature:'unavailable', 'series-count':100, 'simulation-mode':'headless'});
      assertOriginal(h.context.session.game,1,count,order);
      assert.equal(h.calls.length,1);
      assert.equal(h.calls[0].config.mode,ORIGINAL_START_MODE);
      assert.equal(h.saves.length,1);
      assert.equal(h.saves[0].meta.type,'new-game');
      assertOriginal(h.saves[0].session.game,1,count,order);
      for(const [key,value] of [['ddc-game-set',set],['ddc-token-count',String(count)],['ddc-token-order',order],['ddc-game-start-mode',start]]) {
        assert.equal(preferences.get(key),value,'removed preferences are not rewritten');
      }
    });
  }

for(const starter of [0,1]) test(`starter draw ${starter} is honored without an editable starter control`, async () => {
  const h = harness(null,{starterDraws:[starter]});
  await h.click('new'); await h.submit({starter:1-starter});
  assertOriginal(h.context.session.game,starter);
  assert.equal(h.saves[0].session.recipient,starter);
});

test('obsolete invalid form settings cannot inject another game profile or token arrangement', async () => {
  const h = harness(); h.prepare();
  await h.submit({'game-set':'unknown','start-mode':'unknown','token-count':'-5','token-order':'unknown','game-mode':'legacy-mode'});
  assertOriginal(h.context.session.game);
});

test('opening and cancelling setup or resuming a compatible save never reapplies the starting pose', async () => {
  const saved = sessionFor(); rotate(saved.game,1,20);
  const before = structuredClone(saved), h = harness(saved);
  await h.click('new'); await h.click('home'); await h.click('resume');
  assert.equal(h.context.session,saved); assert.deepEqual(saved,before);
  assert.equal(h.context.mode,'handoff');assert.equal(h.masks(),1);
  assert.equal(h.calls.length,0);assert.equal(h.saves.length,0);
});

test('an incompatible save cannot be resumed by a stale resume action', async () => {
  const saved = sessionFor(null,PREVIOUS_GEOMETRY_VERSION), before = structuredClone(saved);
  const h = harness(saved,{incompatibleSavedGame:true});
  await h.click('resume');
  assert.equal(h.masks(),0);assert.equal(h.context.session,saved);assert.deepEqual(saved,before);
  assert.equal(h.saves.length,0);
});

for(const blocked of ['storage','failure']) test(`setup cannot replace or reconfigure a save while blocked by ${blocked}`, async () => {
  const saved = sessionFor(), before = structuredClone(saved);
  const h = harness(saved,{storageReady:blocked!=='storage',failed:blocked==='failure'});
  h.prepare(true);await h.submit();
  assert.equal(h.context.session,saved);assert.deepEqual(saved,before);
  assert.equal(h.calls.length,0);assert.equal(h.saves.length,0);
});

for(const kind of ['current','five','legacy-five','shuffled','mirror','legacy-mode','series']) {
  test(`${kind} rematch always starts the original profile without mutating the old match first`, async () => {
    let saved;
    if(kind==='five') saved = sessionFor(ORIGINAL_START_MODE,ORIGINAL_FIVE_GEOMETRY_VERSION);
    else if(kind==='legacy-five') saved = sessionFor(ORIGINAL_START_MODE,REFERENCE_FIVE_GEOMETRY_VERSION);
    else if(kind==='mirror') saved = newSession(configureStartingPosition(createGame(['Camille','Léa'],0,getGameSet('miroir-50').geometryVersion),{mode:MIROIR50_START_MODE,seed:17}));
    else if(kind==='legacy-mode') { saved = sessionFor(); saved.game.gameMode='legacy-mode'; }
    else saved = sessionFor();
    if(kind==='shuffled') configureStartingTokens(saved.game,'shuffled',123);
    if(kind==='series') {
      saved.game.series=createSeries(8,{id:'former-series',firstStarter:0});
      saved.game.statsId=seriesGameId(saved.game.series);saved.game.simulationMode='headless';
    }
    configurePlayers(saved.game,[{controller:'ai',level:'hard'},{controller:'ai',level:'expert'}]);
    const before=structuredClone(saved), h=harness(saved,{starterDraws:[1],incompatibleSavedGame:!['current','five','shuffled'].includes(kind)});
    await h.click('rematch');
    assert.equal(h.context.session,saved);assert.deepEqual(saved,before);assert.equal(h.saves.length,0);
    await h.submit();
    assert.notEqual(h.context.session,saved);assert.deepEqual(saved,before);
    assertOriginal(h.context.session.game,1,tokenTotal(saved.game.geometryVersion),tokenOrderMode(saved.game));
    assert.deepEqual(Array.from(h.context.session.game.players,player=>player.level),['hard','expert']);
    assert.equal(h.context.incompatibleSavedGame,false);
    assert.equal(h.saves.length,1);
  });
}

test('new human names are normalized, remembered and selectable on subsequent setup and a later app opening', async () => {
  const h = harness(null, { humanRoster: loadHumanRoster(null) });
  h.prepare();
  await h.submit({ controller1: 'human', controller2: 'human', 'saved-name1': 'new', 'saved-name2': 'new', player1: '  Zoe\u0301   Martin  ', player2: '  Noé  ' });
  assert.deepEqual(Array.from(h.context.session.game.players, p => p.name), ['Zoé Martin', 'Noé']);
  const stored = JSON.parse(h.preferences.get('ddc-human-roster'));
  assert.deepEqual(stored.lastNames, ['Zoé Martin', 'Noé']);
  assert.ok(stored.names.includes('Zoé Martin'));assert.ok(stored.names.includes('Noé'));
  h.prepare();
  assert.equal(h.defaults().get('saved-name1'), String(h.context.humanRoster.names.indexOf('Zoé Martin')));
  assert.equal(h.defaults().get('saved-name2'), String(h.context.humanRoster.names.indexOf('Noé')));
  await h.submit({ player1: 'Ignored text for a saved name', player2: 'Ignored text for a saved name' });
  assert.deepEqual(Array.from(h.context.session.game.players, p => p.name), ['Zoé Martin', 'Noé']);
  const reopened = harness(null, { preferences: h.preferences });
  reopened.prepare();
  assert.equal(reopened.defaults().get('saved-name1'), String(reopened.context.humanRoster.names.indexOf('Zoé Martin')));
  assert.equal(reopened.defaults().get('saved-name2'), String(reopened.context.humanRoster.names.indexOf('Noé')));
  await reopened.submit();
  assert.deepEqual(Array.from(reopened.context.session.game.players, p => p.name), ['Zoé Martin', 'Noé']);
});

test('a mixed game ignores the AI name fields and remembers only the chosen human', async () => {
  const roster = rememberHumanNames(loadHumanRoster(null), ['Anaïs', 'Noé'], null);
  const h = harness(null, { humanRoster: roster });
  h.prepare();
  await h.submit({ controller1: 'ai', level1: 'hard', player1: 'Should not be remembered', 'saved-name1': 'new',
    controller2: 'human', 'saved-name2': 'new', player2: '  Éloïse  ' });
  assert.deepEqual(Array.from(h.context.session.game.players, p => p.name), ['IA 1', 'Éloïse']);
  assert.equal(h.context.session.game.players[0].level, 'hard');
  assert.equal(h.context.session.game.players[0].controller, 'ai');
  const stored = JSON.parse(h.preferences.get('ddc-human-roster'));
  assert.deepEqual(stored.lastNames, ['Anaïs', 'Éloïse']);
  assert.ok(!stored.names.includes('IA 1'));assert.ok(!stored.names.includes('Should not be remembered'));
  assert.ok(stored.names.includes('Anaïs'));assert.ok(stored.names.includes('Éloïse'));
});

for(const first of AI_LEVELS) for(const second of AI_LEVELS) {
  test(`two-IA single game applies ${first.id}/${second.id} and preserves human names`, async () => {
    const roster = rememberHumanNames(loadHumanRoster(null), ['Anaïs','Noé'], null);
    const h=harness(null,{humanRoster:roster});h.prepare();
    await h.submit({controller1:'ai',controller2:'ai',level1:first.id,level2:second.id,
      player1:'Injected name 1',player2:'Injected name 2','series-count':100});
    const players=h.context.session.game.players;
    assert.deepEqual(Array.from(players,p=>p.name),['IA 1','IA 2']);
    assert.deepEqual(Array.from(players,p=>p.level),[first.id,second.id]);
    assert.ok(players.every(p=>p.controller==='ai'));
    assertOriginal(h.context.session.game);
    assert.deepEqual(structuredClone(h.context.humanRoster),roster);
  });
}

test('invalid saved-name indices fall back to normalized new human names without selecting a different person', async () => {
  const roster = rememberHumanNames(loadHumanRoster(null), ['Anaïs', 'Noé'], null);
  const h = harness(null, { humanRoster: roster });
  h.prepare();
  await h.submit({ controller1: 'human', controller2: 'human', 'saved-name1': '999', 'saved-name2': '-1',
    player1: '  Zoé  ', player2: '  Émile  ' });
  assert.deepEqual(Array.from(h.context.session.game.players, p => p.name), ['Zoé', 'Émile']);
  assert.deepEqual(JSON.parse(h.preferences.get('ddc-human-roster')).lastNames, ['Zoé', 'Émile']);
});


test('an intentionally empty human roster opens blank fields without resurrecting saved-session names', async () => {
  const saved = sessionFor(ORIGINAL_START_MODE), snapshot = structuredClone(saved);
  const empty = { names: [], lastNames: [null, null] };
  const preferences = new Map([['ddc-human-roster', JSON.stringify(empty)]]);
  const h = harness(saved, { preferences });
  h.prepare(true);
  assert.equal(h.defaults().get('saved-name1'), 'new');assert.equal(h.defaults().get('saved-name2'), 'new');
  assert.equal(h.defaults().get('player1'), '');assert.equal(h.defaults().get('player2'), '');
  assert.deepEqual(structuredClone(h.context.humanRoster), empty);
  await h.submit();
  assert.equal(h.context.session, saved);assert.deepEqual(saved, snapshot);assert.equal(h.saves.length, 0);
  assert.deepEqual(JSON.parse(h.preferences.get('ddc-human-roster')), empty);
});

test('a removed current-session name stays absent when preparation is reopened', () => {
  const saved = sessionFor(ORIGINAL_START_MODE), snapshot = structuredClone(saved);
  const initial = rememberHumanNames(loadHumanRoster(null), ['Camille', 'Léa'], null);
  const roster = removeHumanName(initial, 'Camille', null);
  const h = harness(saved, { humanRoster: roster });
  h.prepare(true);
  assert.equal(h.defaults().get('player1'), '');assert.equal(h.defaults().get('saved-name1'), 'new');
  assert.equal(h.defaults().get('saved-name2'), String(roster.names.indexOf('Léa')));
  assert.ok(!h.context.humanRoster.names.includes('Camille'));
  h.prepare(true);assert.ok(!h.context.humanRoster.names.includes('Camille'));
  assert.deepEqual(saved, snapshot);assert.equal(h.saves.length, 0);
});

for(const count of [5,10]) {
  test(`a ${count}-token rematch keeps its format after the next-game preference changes`, async () => {
    const saved=sessionFor(ORIGINAL_START_MODE,getGameSet('reference',count).geometryVersion), before=structuredClone(saved);
    const h=harness(saved,{tokenCountPreference:count===5?10:5,starterDraws:[1]});
    h.prepare(true,true);assert.match(h.app.innerHTML,new RegExp(`${count} pions`));
    await h.submit({'token-count':count===5?10:5});
    assertOriginal(h.context.session.game,1,count);assert.deepEqual(saved,before);
  });
  test(`a new ${count}-token game follows the preference rather than the existing game format`, async () => {
    const saved=sessionFor(ORIGINAL_START_MODE,getGameSet('reference',count===5?10:5).geometryVersion), before=structuredClone(saved);
    const h=harness(saved,{tokenCountPreference:count});h.prepare(true);
    assert.match(h.app.innerHTML,new RegExp(`${count} pions`));
    await h.submit({'token-count':count===5?10:5});assertOriginal(h.context.session.game,0,count);assert.deepEqual(saved,before);
  });
}

for(const [stored,expected] of [[null,10],['5',5],['10',10],['6',10],['05',10],['',10],['unknown',10]]) {
  test(`token-format preference ${String(stored)} loads as ${expected}`, () => {
    const context=vm.createContext({localStorage:{getItem:()=>stored}});
    vm.runInContext(between('let tokenCountPreference =','\nlet humanRoster ='),context);
    assert.equal(vm.runInContext('tokenCountPreference',context),expected);
  });
}

function formatScreensHarness({count=10,order='ordered',saved=null,incompatible=false,blocked=false}={}) {
  const changes=new Map(),writes=[],previews=[];
  const countControl={value:String(count),addEventListener:(event,callback)=>changes.set(`count-${event}`,callback)};
  const orderControl={value:order,addEventListener:(event,callback)=>changes.set(`order-${event}`,callback)};
  const status={textContent:''};
  const app={innerHTML:'',querySelector:selector=>selector==='[name="token-count"]'?countControl:selector==='[name="token-order"]'?orderControl:selector==='#game-options-status'?status:null};
  const context=vm.createContext({app,tokenCountPreference:count,tokenOrderPreference:order,session:saved,incompatibleSavedGame:incompatible,
    tokenOrderMode,startingOrderLabel:value=>value==='shuffled'?'départ mélangé':'départ dans l’ordre',
    brand:'CASCADO',originalFormatLabel:value=>value===5?'5 pions · une glissière':'10 pions · deux glissières',
    stopMotion(){},audioOption:()=>'',bindAudioOption(){},focusFirst(){},getGameSet,tokenTotal,
    sound:{enabled:true,volume:35},musicEnabled:true,musicVolume:20,
    SOUND_PREFERENCE_KEY:'sound',SOUND_VOLUME_KEY:'sound-volume',MUSIC_ENABLED_KEY:'music',MUSIC_VOLUME_KEY:'music-volume',
    rulesPreviewMarkup({geometryVersion}){previews.push(geometryVersion);return '';},
    localStorage:{setItem(key,value){if(blocked)throw new Error('Storage blocked');writes.push([key,value]);}},
  });
  vm.runInContext(between('function renderOptions()','\nfunction saveAudioPreference(')
    +between('function renderRules()','\nasync function confirmReveal'),context);
  return {context,app,writes,previews,status,
    options:()=>vm.runInContext('renderOptions()',context),rules:()=>vm.runInContext('renderRules()',context),
    choose(value){countControl.value=String(value);changes.get('count-change')({target:countControl});},
    chooseOrder(value){orderControl.value=value;changes.get('order-change')({target:orderControl});},
  };
}

for(const count of [5,10]) test(`options persist the ${count}-token format without changing the saved match`, () => {
  const saved=sessionFor(ORIGINAL_START_MODE,getGameSet('reference',count===5?10:5).geometryVersion), before=structuredClone(saved);
  const h=formatScreensHarness({saved});h.options();h.choose(count);
  assert.equal(h.context.tokenCountPreference,count);assert.deepEqual(h.writes,[['ddc-token-count',String(count)]]);
  assert.deepEqual(saved,before);
  assert.doesNotMatch(h.app.innerHTML,/name="(?:game-set|start-mode|game-mode)"/);
  h.choose(6);assert.equal(h.context.tokenCountPreference,count);assert.equal(h.writes.length,1);
});

test('optional preference-storage failure keeps the chosen format for the current window',()=>{
  const h=formatScreensHarness({blocked:true});h.options();h.choose(5);
  assert.equal(h.context.tokenCountPreference,5);assert.deepEqual(h.writes,[]);
  assert.match(h.status.textContent,/cette fenêtre/);
});

for(const count of [5,10]) for(const hasCurrentMatch of [false,true]) {
  test(`${count}-token rules and 3D preview follow ${hasCurrentMatch?'the current match':'the next-game preference'}`,()=>{
    const saved=hasCurrentMatch?sessionFor(ORIGINAL_START_MODE,getGameSet('reference',count).geometryVersion):null;
    const h=formatScreensHarness({saved,count:hasCurrentMatch?(count===5?10:5):count});h.rules();
    assert.deepEqual(h.previews,[getGameSet('reference',count).geometryVersion]);
    assert.match(h.app.innerHTML,new RegExp(count===5?'Chacun possède cinq pions':'Chacun possède dix pions'));
    assert.match(h.app.innerHTML,new RegExp(count===5?'sors les cinq pions':'sors les dix pions'));
  });
}

test('rules ignore the format of an incompatible old match and preview the selected original format',()=>{
  const saved=sessionFor(null,PREVIOUS_GEOMETRY_VERSION), before=structuredClone(saved);
  const h=formatScreensHarness({saved,incompatible:true,count:10});h.rules();
  assert.deepEqual(h.previews,[GEOMETRY_VERSION]);assert.match(h.app.innerHTML,/Chacun possède dix pions/);
  assert.deepEqual(saved,before);
});


for(const [stored,expected] of [[null,'ordered'],['ordered','ordered'],['shuffled','shuffled'],['unknown','ordered'],['','ordered']]) {
  test(`starting-order preference ${String(stored)} loads as ${expected}`,()=>{
    const context=vm.createContext({localStorage:{getItem:()=>stored}});
    vm.runInContext(between('let tokenOrderPreference =','\nlet humanRoster ='),context);
    assert.equal(vm.runInContext('tokenOrderPreference',context),expected);
  });
}

for(const count of [5,10]) {
  test(`new ${count}-token shuffles draw fresh seeds and give both faces identical lanes`,async()=>{
    const h=harness(null,{tokenCountPreference:count,tokenOrderPreference:'shuffled',tokenSeeds:[123,456]});
    h.prepare();assert.match(h.app.innerHTML,/départ mélangé/);await h.submit();
    const first=structuredClone(h.context.session.game);assertOriginal(first,0,count,'shuffled');
    assert.equal(first.tokenStart.seed,123);
    h.prepare();await h.submit();const second=h.context.session.game;assertOriginal(second,0,count,'shuffled');
    assert.equal(second.tokenStart.seed,456);assert.deepEqual(h.tokenSeedDraws,[123,456]);
    assert.notDeepEqual(second.faces[0].queue,first.faces[0].queue);
  });
  for(const order of ['ordered','shuffled']) test(`${count}-token ${order} rematch preserves its original arrangement despite future settings`,async()=>{
    const saved=sessionFor(ORIGINAL_START_MODE,getGameSet('reference',count).geometryVersion);
    configureStartingTokens(saved.game,order,123);const initial=[...saved.game.faces[0].queue];
    rotate(saved.game,1,20);const before=structuredClone(saved);
    const h=harness(saved,{tokenCountPreference:count===5?10:5,tokenOrderPreference:order==='ordered'?'shuffled':'ordered',tokenSeeds:[999]});
    h.prepare(true,true);await h.submit();
    assertOriginal(h.context.session.game,0,count,order);
    assert.deepEqual(h.context.session.game.faces[0].queue,initial);
    assert.deepEqual(h.context.session.game.faces[1].queue,initial);
    if(order==='shuffled')assert.equal(h.context.session.game.tokenStart.seed,123);
    assert.deepEqual(h.tokenSeedDraws,[],'a rematch draws no new shuffle seed');assert.deepEqual(saved,before);
  });
}

for(const order of ['ordered','shuffled']) test(`options persist ${order} starting order without changing the current match`,()=>{
  const saved=sessionFor(),before=structuredClone(saved),h=formatScreensHarness({saved});h.options();h.chooseOrder(order);
  assert.equal(h.context.tokenOrderPreference,order);assert.deepEqual(h.writes,[['ddc-token-order',order]]);assert.deepEqual(saved,before);
  h.chooseOrder('unknown');assert.equal(h.context.tokenOrderPreference,order);assert.equal(h.writes.length,1);
  assert.match(h.app.innerHTML,/Les sorties restent de 1 à 5/);
});

test('shuffle preference storage failure keeps the selection in this window',()=>{
  const h=formatScreensHarness({blocked:true});h.options();h.chooseOrder('shuffled');
  assert.equal(h.context.tokenOrderPreference,'shuffled');assert.deepEqual(h.writes,[]);assert.match(h.status.textContent,/cette fenêtre/);
});

test('rules explain shuffled starts and retain the required ascending exits',()=>{
  const h=formatScreensHarness({order:'shuffled'});h.rules();
  assert.match(h.app.innerHTML,/Le départ est mélangé/);assert.match(h.app.innerHTML,/même combinaison/);assert.match(h.app.innerHTML,/sortir de 1 à 5/);
  const saved=sessionFor();configureStartingTokens(saved.game,'shuffled',123);
  const current=formatScreensHarness({saved,order:'ordered'});current.rules();assert.match(current.app.innerHTML,/Le départ est mélangé/);
});
