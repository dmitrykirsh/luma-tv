'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const app = readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8');
function part(from, until) {
  const start = app.indexOf(from), end = app.indexOf(until, start);
  assert.ok(start >= 0 && end > start);
  return app.slice(start, end);
}
function clock() {
  const jobs = new Map();
  let id = 0;
  return {
    jobs, moving: false,
    setTimeout(fn) { jobs.set(++id, fn); return id; },
    clearTimeout(key) { jobs.delete(key); },
    run() {
      assert.equal(jobs.size, 1);
      const [[key, fn]] = jobs;
      jobs.delete(key);
      return fn();
    }
  };
}

test('Home rows publish together after motion and flush before the launcher takes over', () => {
  const timer = clock(), writes = [], published = [];
  let onHidden;
  const document = { addEventListener(name, fn) { if (name === 'visibilitychange') onHidden = fn; } };
  const feed = runInNewContext(part('const feedCard =', 'async function feedEnrich(') + '({feedSet,feedPublish})', {
    ...timer, tvMotionActive: () => timer.moving, document, S: {}, rate: () => 0, posterOf: () => '',
    feedEnrich() {}, tvStats: () => ({}), tvFavs: () => [],
    localStorage: {getItem: () => null, setItem(key, value) { writes.push([key, JSON.parse(value)]); }},
    NATIVE: {publish: json => published.push(JSON.parse(json))}
  });
  timer.moving = true;
  feed.feedSet('rNew', [{id:1}]);
  feed.feedSet('tm0', [{id:2}]);
  feed.feedSet('rNew', [{id:3}]);
  timer.run();
  assert.equal(writes.length, 0);
  assert.equal(published.length, 0);
  timer.moving = false;
  timer.run();
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'luma.tv.fsec');
  assert.equal(writes[0][1].rNew[0].id, 3);
  assert.equal(published[0].hero[0].id, 2);
  feed.feedPublish();
  timer.run();
  assert.equal(writes.length, 1, 'Publishing history alone rewrote the cached rows');
  timer.moving = true;
  feed.feedSet('tm0', [{id:4}]);
  document.hidden = true;
  onHidden();
  assert.equal(timer.jobs.size, 0);
  assert.equal(published.at(-1).hero[0].id, 4);
});

test('Catalog metadata waits for idle, shares a batch, and ignores a detached grid', async () => {
  const timer = clock(), requests = [];
  const card = id => ({dataset: {id}, sub: {textContent:'year'}});
  const cards = [card('1'), card('tmdb:movie:2')];
  const grid = { isConnected:true, querySelectorAll: () => cards.filter(c => !c.dataset.e) };
  let finish;
  const enrich = runInNewContext(part('const CARD_INFO =', 'async function apiPost(') +
    part('function enrichCards(', 'const skel =') + 'enrichCards', {
    ...timer, tvMotionActive: () => timer.moving,
    $: (s, root) => root ? root.sub : grid,
    apiPost(url, data) {
      requests.push([...data.ids]);
      return new Promise(resolve => { finish = resolve; });
    }
  });
  timer.moving = true;
  enrich();
  await timer.run();
  assert.equal(requests.length, 0);
  timer.moving = false;
  const first = timer.run();
  cards.push(card('3'));
  enrich();
  assert.equal(timer.jobs.size, 0);
  timer.moving = true;
  finish({items:[{id:1, year:2020}]});
  await first;
  await timer.run();
  assert.equal(cards[0].sub.textContent, 'year');
  timer.moving = false;
  const next = timer.run();
  assert.equal(cards[0].sub.textContent, '2020');
  assert.deepEqual(requests, [['1'], ['3']]);
  grid.isConnected = false;
  finish({items:[{id:3, year:2021}]});
  await next;
  assert.equal(timer.jobs.size, 0);
  assert.equal(cards[2].sub.textContent, 'year');
});

test('Delayed catalog page cannot steal focus from an already selected highlight', async () => {
  const document = {activeElement: null}, highlight = {};
  const sort = {focus() { document.activeElement = sort; }};
  let finish;
  const render = runInNewContext(part('async function renderSection(', 'const tvCatalogCards =') + 'renderSection', {
    document, view:{}, tvBrowseTmdb: () => false, SORTS:[['popular','Popular']],
    capw: String, esc: String, tvUtilityHeader: String, skel: () => '',
    secState:{gen:0}, catalogHistory:new Map(), SECTIONS:{films:{title:'Films'}},
    $: s => s === '#sectionHighlights' ? {} : sort, tvMountHighlights() {}, alive: () => true,
    loadMore: () => new Promise(resolve => { finish = resolve; })
  });
  const normal = render({name:'films'}, 1);
  finish();
  await normal;
  assert.equal(document.activeElement, sort);
  const delayed = render({name:'films'}, 2);
  document.activeElement = highlight;
  finish();
  await delayed;
  assert.equal(document.activeElement, highlight);
});

test('Home loads the first ten covers and requests offscreen ones only when approached', () => {
  const deferred = new Set(), waiting = [{ dataset: { posterSrc: 'cover.jpg' } }];
  const track = { querySelectorAll: () => waiting };
  let notify;
  const context = {
    document: { getElementById: () => ({ querySelector: () => track }) },
    route: {name: 'home'}, hookImages() {}, preparePosters() {},
    cardHTML: (item, key, opt) => opt.defer ? '-' : '+',
    IntersectionObserver: class {
      constructor(fn, opts) { notify = fn; assert.equal(opts.root, track); }
      observe(img) { deferred.add(img); }
      unobserve(img) { deferred.delete(img); }
    }
  };
  const fill = runInNewContext(part('function fillRail(', 'let posterFix') + 'fillRail', context);
  const items = Array.from({length:11}, (_,id) => ({id}));
  fill('tm0', items);
  assert.match(track.innerHTML, /\+{10}-</);
  const target = waiting[0];
  notify([{target, isIntersecting:false}]);
  assert.equal(target.src, undefined);
  assert.equal(deferred.size, 1);
  notify([{target, isIntersecting:true}]);
  assert.equal(target.src, 'cover.jpg');
  assert.equal(target.dataset.posterSrc, undefined);
  assert.equal(deferred.size, 0);
  context.IntersectionObserver = undefined;
  fill('tm0', items);
  assert.match(track.innerHTML, /\+{11}</);
});

test('Poster decoding yields to navigation and ignores detached cards', () => {
  const timer = clock(), decoded = [];
  const queue = runInNewContext(part('const queuedPosters =', 'function appendPosterCards(') + 'preparePosters', {
    document: {hidden:false}, setTimeout:timer.setTimeout,
    window: {tvMotionActive: () => timer.moving}
  });
  const images = Array.from({length:8}, (_,i) => ({
    isConnected:i !== 1, complete:true, decode:async () => { decoded.push(i); }
  }));
  queue({querySelectorAll: () => images}, 5);
  timer.moving = true;
  timer.run();
  assert.deepEqual(decoded, []);
  timer.moving = false;
  timer.run();
  assert.deepEqual(decoded, [0,2,3]);
  timer.run();
  assert.deepEqual(decoded, [0,2,3,4]);
  assert.equal(timer.jobs.size, 0);
});
