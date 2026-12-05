'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const app = readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8');
const normalize = app.match(/^function normalizeLegacyTmdbKey\([^\n]*[\s\S]*?^}/m)?.[0];
const routeId = app.match(/^const mediaRouteId = .+$/m)?.[0];
const bridge = app.slice(app.indexOf('function playSourceHistoryEntry('), app.indexOf('function heroBuild('));

function fixture() {
  let pending = '';
  let reads = 0;
  const actions = [];
  const scope = vm.createContext({
    NATIVE: { takeLink() { reads++; const link = pending; pending = ''; return link; } },
    window: { lumaOpenTv: id => actions.push(['tv', id]) },
    document: { readyState: 'loading' },
    homeReady: false,
    go: (route, arg) => actions.push([route, arg.id, arg.autoplay]),
    playerOpen: () => false,
    closePlayer: () => actions.push(['closed']),
    playVkTitle: (entry, _seasons, _season, _episode, video) => actions.push(['vk', entry.id, video.id]),
    playRutubeTitle: (entry, _seasons, _season, _episode, video) => actions.push(['rutube', entry.id, video.id, video.duration]),
    S: { history: [] }
  });
  vm.runInContext([normalize, routeId, bridge].join('\n'), scope);
  return {
    scope,
    actions,
    notify: scope.window.lumaTakeLauncherLink,
    ready() { scope.homeReady = true; scope.document.readyState = 'complete'; },
    queue(target, id, play = false) { pending = JSON.stringify({ target, id, play }); },
    reads: () => reads
  };
}

test('consumes the cold launcher link once after home and scripts are ready', () => {
  const f = fixture();
  f.queue('open', 'tmdb:tv:1399', true);
  f.notify();
  f.scope.homeReady = true;
  f.notify();
  assert.equal(f.reads(), 0);
  f.ready();
  f.notify();
  f.notify();
  assert.deepEqual(f.actions, [['details', 'tmdb:tv:1399', true]]);
});

test('warm links keep movie, TV, native and AnimeOn identities and autoplay choice', () => {
  const f = fixture();
  f.ready();
  for (const [id, play] of [['tmdb:movie:1399', false], ['tmdb:1399', true], ['992', true], ['ao:anime-title-2026', false]]) {
    f.queue('open', id, play);
    f.notify();
  }
  f.queue('tv', 'channel:mock,2');
  f.notify();
  assert.deepEqual(f.actions, [
    ['details', 'tmdb:movie:1399', false],
    ['details', 'tmdb:movie:1399', true],
    ['details', 992, true],
    ['details', 'ao:anime-title-2026', false],
    ['tv', 'channel:mock,2']
  ]);
});

test('source links resume only an exact historical VK or Rutube video', () => {
  const f = fixture();
  f.ready();
  const rutube = 'c0ffee00000000000000000000000000';
  f.scope.S.history = [{ id: 'vk:-100_200' }, { id: 'rutube:' + rutube, rutubeDuration: 1812 }];
  f.scope.playerOpen = () => true;
  for (const [id, play] of [['vk:-100_200', false], ['vk:-100_201', true], ['vk:-100_200', true], ['rutube:' + rutube, true]]) {
    f.queue('open', id, play);
    f.notify();
  }
  assert.deepEqual(f.actions, [
    ['closed'], ['vk', 'vk:-100_200', '-100_200'],
    ['closed'], ['rutube', 'rutube:' + rutube, rutube, 1812]
  ]);
});

test('launcher continuation and favorites both keep IDs as stored', () => {
  const feedCard = app.match(/^const feedCard = .+$/m)?.[0];
  const publish = app.slice(app.indexOf('function feedPublish('), app.indexOf('let feedBusy'));
  const ids = [992, 'tmdb:movie:992', 'tmdb:tv:992', 'ao:example-2026', 'vk:-100_200', 'rutube:c0ffee00000000000000000000000000'];
  const titles = ids.map(id => ({ id, name: 'Example' }));
  let result;
  const scope = vm.createContext({
    NATIVE: { publish: feed => { result = JSON.parse(feed); } },
    S: { history: titles, favs: titles },
    feedSecs: {}, feedT: 0, withBd: item => item, rate: () => 0, posterOf: () => '',
    historyProgressPct: () => 24, feedTvList: () => ({}), feedEnrich() {},
    clearTimeout() {}, setTimeout: callback => { callback(); return 1; }
  });
  vm.runInContext(feedCard + '\n' + publish + '\nfeedPublish();', scope);
  assert.deepEqual(result.cont.map(x => x.id), ids);
  assert.deepEqual(result.favs.map(x => x.id), ids);
  assert.equal(result.cont[1].pct, 24);
});
