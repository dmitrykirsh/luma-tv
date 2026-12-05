'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

test('AnimeOn episode cards use the media CDN for WebP and retain supplied legacy JPEGs', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/animeon.js'), 'utf8');
  const api = 'https://api.animeon.co';
  const cdn = 'https://ab18cf62-4b99-4613-a8c1-c801eda74545.selcdn.net';
  const webp = '/vst/1735/2/opaque/05.webp';
  const legacy = '/media/anime/screenshot/1735/3_1.jpg';
  const external = 'https://i.kodikres.com/screenshots/seria/123/0.jpg';
  const provider = {
    anime_url: 'test-anime-1735',
    imdb_id: 'tt0988824',
    material_data: { aired_at: '2007-02-15' },
    episode_screenshots: {
      2: ['/media' + webp, null, '/media' + webp, external],
      3: [legacy],
      4: ['http://example.test/unsupported.webp'],
      invalid: ['/media' + webp]
    }
  };
  const store = { animeonHost: api };
  const requests = [];
  const context = vm.createContext({
    AbortSignal,
    tvPx: address => address,
    tvX: () => store,
    save() {},
    fetch: async address => {
      requests.push(address);
      return { ok: true, json: async () => provider };
    }
  });
  vm.runInContext(code.slice(0, code.indexOf('function aoCompactToTv')), context);
  const result = JSON.parse(JSON.stringify(await vm.runInContext('aoCall("info", "test-anime-1735")', context)));

  assert.deepEqual(requests, [`${api}/api/anime/test-anime-1735`]);
  assert.deepEqual(result.episodeStills, { 2: cdn + webp, 3: api + legacy });
  assert.deepEqual(result.episodeStillAlternatives, { 2: [cdn + webp, external], 3: [api + legacy] });
  assert.deepEqual(result.stills, [cdn + webp, external, api + legacy]);
  assert.equal(result.imdbId, 'tt0988824');
  assert.equal(result.airedAt, '2007-02-15');
});

test('AnimeOn TV artwork verifies the first part by IMDb and uses exact later-season stills', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/app.js'), 'utf8');
  const first = { season_number: 1, id: 54140, air_date: '2009-04-02' };
  const second = { season_number: 2, id: 54141, air_date: '2009-09-24' };
  const series = {
    id: 45502, name: 'Клинок королевы', original_name: 'クイーンズブレイド',
    first_air_date: first.air_date, genre_ids: [16], backdrop_path: '/show.jpg',
    external_ids: { imdb_id: 'tt1407599' }, seasons: [first, second],
    images: { backdrops: [{file_path:'/show.jpg'}], logos: [{iso_639_1:'en',file_path:'/title.png'}] }
  };
  const requests = [];
  let seasonResponse = {...second, episodes: [{still_path:'/own-episode.jpg'}]};
  const context = vm.createContext({ TV_TYPES:[7], tmdb:async (address, params) => {
    requests.push([address,params]);
    if (address === '/find/tt1407599') return { tv_results:[series] };
    if (address.startsWith('/find/')) return { tv_results:[] };
    if (address === '/search/tv') return { results:[series] };
    if (address === '/tv/45502/season/2') return seasonResponse;
    if (address === '/tv/45502') return series;
    assert.fail('Unexpected TMDB address ' + address);
  }});
  const declarations = ['tmdbSelectMatch', 'tvAnimeSeasonMatch', 'tvAnimeTmdbArt', 'tmFindRaw', 'tmdbArt']
    .map(name => code.match(new RegExp('^(?:async )?function ' + name + '\\([\\s\\S]*?^}', 'm'))[0]);
  vm.runInContext(declarations.join('\n'),context);
  const resolve = vm.runInContext('tmFindRaw',context);
  const item = (title, imdbId, airedAt) => ({type:7,year:2009,name:'Неточное имя',_ao:{title,imdbId,airedAt}});

  const starter = await resolve(item('Клинок королевы [ТВ-1]', 'tt1407599', first.air_date));
  assert.equal(starter.backdrop, '/show.jpg');
  assert.equal(starter.logo, '/title.png');
  assert.deepEqual(requests.map(([address])=>address), ['/find/tt1407599','/tv/45502']);

  const sequel = item('Клинок королевы [ТВ-2]', 'tt1515985', second.air_date);
  const season = await resolve(sequel);
  assert.equal(season.backdrop, '/own-episode.jpg');
  assert.equal(season.imdb, 'tt1515985');
  assert.ok(requests.some(([address, params]) => address === '/search/tv' && params.query === 'Клинок королевы'));

  seasonResponse = {...seasonResponse,id:54140};
  assert.equal((await resolve(sequel)).backdrop, '');
  const unrelated = item('Клинок королевы [ТВ-2]', 'tt1515985', '2009-09-25');
  assert.equal(await resolve(unrelated), null);
});
