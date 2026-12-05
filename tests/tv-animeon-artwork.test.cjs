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
});
