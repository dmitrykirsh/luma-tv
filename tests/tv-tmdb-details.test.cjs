'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/app.js'),'utf8');
const declaration = name => source.match(new RegExp('^(?:async )?function ' + name + '\\([^\\n]*[\\s\\S]*?^}', 'm'))?.[0];

test('TMDB cards preserve exact movie and TV identities through details and artwork', async () => {
  const calls = [];
  const movie = {id:992,title:'Одно название',original_title:'A Title',release_date:'2021-01-20',poster_path:'/film.jpg',overview:'Описание',vote_average:8,credits:{cast:[{id:8,name:'Актёр',character:'Герой'}]}};
  const series = {id:992,name:'Другое название',first_air_date:'2024-03-08',overview:'Сериал',seasons:[{season_number:0,episode_count:1},{season_number:2,episode_count:3}],aggregate_credits:{crew:[{id:5,name:'Режиссёр',jobs:[{job:'Director'}]}]}};
  const sandbox = {tmdbArtParams:{append_to_response:'credits'},movie,series,TMI:(p,size) => size + p,tmdb:async url => {calls.push(url);return url.startsWith('/movie/') ? movie : series;}};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(['tmdbCardIdentity','tmdbCard','tmdbTitleInfo','tmdbArt','tmdbLumaPlayable'].map(declaration).join('\n'),ctx);
  assert.equal(vm.runInContext('tmdbCard(movie,"movie").id',ctx),'tmdb:movie:992');
  assert.equal(vm.runInContext('tmdbCard(series,"tv").id',ctx),'tmdb:tv:992');
  const d = await vm.runInContext('tmdbTitleInfo(tmdbCardIdentity("tmdb:movie:992"))',ctx);
  const tv = await vm.runInContext('tmdbTitleInfo(tmdbCardIdentity("tmdb:tv:992"))',ctx);
  const imported = await vm.runInContext('tmdbTitleInfo(tmdbCardIdentity("tmdb:992"))',ctx);
  assert.equal(d.poster,'w342/film.jpg');
  assert.equal(imported.id,d.id);
  assert.equal(d.people.actors[0].characters[0],'Герой');
  assert.equal(tv.people.directors[0].id,5);
  assert.equal(JSON.stringify(tv.episodes),'{"2":[1,2,3]}');
  assert.deepEqual(calls,['/movie/992','/tv/992','/movie/992']);
  sandbox.detail = tv;
  assert.equal(vm.runInContext('tmdbLumaPlayable(detail,2,3)',ctx),false);
  tv.iframe_uri = 'https://example.test';
  tv._lumaEpisodes = {2:[1]};
  assert.equal(vm.runInContext('tmdbLumaPlayable(detail,2,1)',ctx),true);
  assert.equal(vm.runInContext('tmdbLumaPlayable(detail,2,3)',ctx),false);
});

test('Legacy backup movie ids restore current favorites, history, source progress and removals', () => {
  const now = Date.now(), S = {
    favs:[{id:'tmdb:17',at:now-3}],
    history:[{id:'tmdb:17',ts:now-3},{id:'tmdb:tv:17',ts:now-4}],
    progress:{'tmdb:17':{t:35,d:400,ts:now-3}},
    seen:{}, extra:{}, gone:{}, secrets:{}
  };
  const ctx = vm.createContext({ S, window:{}, save(){} });
  vm.runInContext(source.slice(source.indexOf('const mergeFavorites ='), source.indexOf('/* ================= API')) + '\nthis.importMedia = mergeBackup;',ctx);
  assert.equal(S.history[0].id,'tmdb:movie:17');
  ctx.importMedia({app:'Luma',data:{
    favs:[{id:'tmdb:movie:17',at:now-1}],
    history:[{id:'tmdb:17',ts:now-1,source:'vk',vkId:'1_2'}],
    progress:{'vk~1_2~tmdb:17':{t:67,d:400,ts:now-1}},
    sourceHistory:{'vk~1_2~tmdb:17':{id:'tmdb:17',ts:now-1}},
    gone:{'f:tmdb:17':now}
  }});
  assert.equal(S.favs.length,0);
  assert.deepEqual(Array.from(S.history, item => item.id),['tmdb:movie:17','tmdb:tv:17']);
  assert.equal(S.history[0].vkId,'1_2');
  assert.equal(S.progress['tmdb:movie:17'].t,35);
  assert.equal(S.progress['vk~1_2~tmdb:movie:17'].t,67);
  assert.equal(S.extra.sourceHistory['vk~1_2~tmdb:movie:17'].id,'tmdb:movie:17');
});

test('TMDB shelves exclude unreleased, posterless and talk-show rows', () => {
  const ctx = vm.createContext({tvToday:() => '2026-12-05'});
  vm.runInContext(declaration('tvTmdbInShowcase'),ctx);
  const value = exp => vm.runInContext(exp,ctx);
  assert.equal(value('tvTmdbInShowcase({first_air_date:"2043-01-01",poster_path:"/soon"},"tv")'),false);
  assert.equal(value('tvTmdbInShowcase({first_air_date:"2020-01-01"},"tv")'),false);
  assert.equal(value('tvTmdbInShowcase({first_air_date:"2020-01-01",poster_path:"/art",genre_ids:[10767]},"tv")'),false);
  assert.equal(value('tvTmdbInShowcase({release_date:"2027-01-01",poster_path:"/art"},"movie",true)'),true);
});
