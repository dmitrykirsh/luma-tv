'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const assets = path.join(__dirname, '../app/src/main/assets');
const read = name => fs.readFileSync(path.join(assets, name), 'utf8');
const app = read('app.js');
const mediaRoutes = [
  app.match(/^function normalizeLegacyTmdbKey\([\s\S]*?^}/m)[0],
  app.match(/^function tmdbCardIdentity\([\s\S]*?^}/m)[0],
  app.match(/^const mediaRouteId = .*$/m)[0],
].join('\n');

function navigation(file) {
  const listeners = [], routes = [];
  const context = vm.createContext({
    S: { history: [], favs: [], extra: {} },
    window: { RENDER: {} },
    document: { addEventListener(event, listener) { if (event === 'click') listeners.push(listener); } },
    setTimeout() {},
    setInterval() {},
    go(page, { id }) { routes.push([page, id]); },
    save: () => true,
    $: () => null,
  });
  vm.runInContext(mediaRoutes + '\n' + read(file), context);
  return { context, routes, click(key, id) {
    for (const listener of listeners) {
      listener({ target: { closest: selector => selector === `[data-${key}]` ? { dataset: { [key]: id }, querySelector: () => null } : null } });
    }
  } };
}

test('activity opens the exact TMDB title and accepts legacy movie IDs', () => {
  const activity = navigation('activity.js');
  for (const id of ['tmdb:tv:17', 'tmdb:movie:17', 'tmdb:17', 'ao:anime-17', '17', 'tmdb:invalid']) activity.click('activityid', id);
  assert.deepEqual(activity.routes, [
    ['details', 'tmdb:tv:17'],
    ['details', 'tmdb:movie:17'],
    ['details', 'tmdb:movie:17'],
    ['details', 'ao:anime-17'],
    ['details', 17],
  ]);
});

test('upcoming and imported notices keep TMDB identities when opening details', () => {
  const reminders = navigation('notifications.js');
  reminders.context.S.extra.notifications = {
    snapshot: {},
    items: [{ id: 'movie', routeId: 'tmdb:17', read: true }],
  };
  reminders.click('upcoming', 'tmdb:tv:17');
  reminders.click('notice', 'movie');
  assert.deepEqual(reminders.routes, [['details', 'tmdb:tv:17'], ['details', 'tmdb:movie:17']]);
});

test('synced Windows episode notices replace their legacy TV copies without clearing the read marker', () => {
  const reminders = navigation('notifications.js');
  const state = {
    snapshot: {},
    items: [{ id: 'luma:12:2:4,2:3', at: 10, read: true, routeId: 12 }],
  };
  reminders.context.S.extra.notifications = state;
  reminders.context.incoming = [{ id: 'episodes:luma:12:2:3,2:4', at: 11, read: false, routeId: 12 }];
  vm.runInContext('mergeTvNoticeBackup({ lumaNotifications: incoming })', reminders.context);
  assert.deepEqual(JSON.parse(JSON.stringify(state.items)), [{ ...reminders.context.incoming[0], read: true }]);
  reminders.click('notice', state.items[0].id);
  assert.deepEqual(reminders.routes, [['details', 12]]);
});
