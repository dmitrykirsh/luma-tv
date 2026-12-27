'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const read = file => readFileSync(path.join(__dirname, '../app/src/main/assets', file), 'utf8');
const app = read('app.js'), details = read('details.js');
const selection = app.slice(app.indexOf('function seasonsOf('), app.indexOf('let det = null'));
function fixture(title, history = []) {
  const calls = [];
  const chooseSeason = details.slice(details.indexOf('if (el.dataset.franchiseSeason)'), details.indexOf('if (el.dataset.franchiseRetry)'));
  const actions = app.slice(app.indexOf('const act = el.dataset.act;', app.indexOf('if (el.dataset.pkSeason)')), app.indexOf("else if (act === 'fav')", app.indexOf('if (el.dataset.pkSeason)')));
  const api = runInNewContext([selection,
    'const seasons = seasonsOf(d);',
    'const det = {d, seasons, serial:seasons.length > 0, ...tvDetailStart(d,seasons)};',
    'function click(el) {', chooseSeason, actions, '}',
    '({det, click})'
  ].join('\n'), {
    d:title, S:{history}, selectTab() {}, $: () => null,
    playItem: (d, seasons, s, e) => calls.push(['play', s, e]),
    tvOpenVodSources: (d, seasons, s, e) => calls.push(['menu', s, e])
  });
  return {det:api.det, select:season => api.click({dataset:{franchiseSeason:season}}),
    check(season, episode) {
      for (const act of ['watch','source']) api.click({dataset:{act}});
      assert.deepEqual(calls.splice(0), [['play', season, episode], ['menu', season, episode]]);
    }
  };
}
const series = {id:94996, type:3, episodes:{1:[2,0,1], 2:['4','0','3'], 3:[0]}};

test('Watch and the source menu start on a regular episode without moving or hiding specials', () => {
  const f = fixture(series);
  f.check('1', 1);
  assert.deepEqual(Array.from(f.det.seasons[0].episodes), [0,1,2]);
  assert.deepEqual(series.episodes[1], [2,0,1]);
  f.select('2');
  f.check('2', '3');
  f.select('3');
  f.check('3', 0);
});

test('Resuming any watched episode including zero takes priority over the default', () => {
  for (const episode of [0, '0', 2]) {
    const f = fixture(series, [{id:'94996', season:1, episode}]);
    f.check('1', episode);
    f.select('2');
    f.check('2', '3');
    f.select('1');
    f.check('1', episode);
  }
});

test('Films, shows and anime keep their existing launch semantics', () => {
  fixture({id:9,type:1}).check(null, null);
  fixture({...series,type:4}).check('1',0);
  fixture({...series,type:7}).check('1',0);
  fixture({...series,_ao:{}}).check('1',0);
  fixture({...series,type:5}).check('1',1);
});
