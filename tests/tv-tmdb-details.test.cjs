'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/app.js'),'utf8');
const declaration = name => source.match(new RegExp('^(?:async )?function ' + name + '\\([^\\n]*[\\s\\S]*?^}', 'm'))?.[0];
const backupSource = source.slice(source.indexOf('const mergeFavorites ='), source.indexOf('/* ================= API'));

test('AnimeOn franchise keeps provider titles for both native and TMDB anime routes', async () => {
  const animeon = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/animeon.js'),'utf8');
  const code = animeon.match(/^async function tvAnimeOnTitle\([\s\S]*?^}/m)[0];
  const find = vm.runInNewContext(code + '\n tvAnimeOnTitle');
  const item = {id:'tmdb:tv:31910',name:'Наруто: Ураганные хроники',origin_name:'ナルト 疾風伝',year:2007,type:7};
  const slug = 'naruto-uragannye-hroniki-1735';
  const franchise = {currentId:9,nodes:[{id:9,name:item.name},{id:10,kind:'movie'},{id:11,kind:'special'}]};
  const detail = {slug,title:'Наруто [ТВ-2]',titleOrig:'Naruto: Shippuuden',type:7,year:2007,franchise,genres:['Сёнен','Боевые искусства']};
  const hits = [{slug,title:item.name,type:7,year:2007},{slug:'remake',title:item.name,type:7,year:2024}];
  const calls = [];
  const lookup = async (kind, key) => { calls.push([kind,key]); return kind === 'search' ? hits : detail; };

  const matched = await find(item,lookup);
  assert.equal(matched.franchise,franchise);
  assert.deepEqual(matched.genres,['Сёнен','Боевые искусства']);
  assert.deepEqual(calls.filter(([kind]) => kind === 'info'),[['info',slug]]);
  assert.equal(await find({...item,_ao:detail},() => assert.fail('Native anime already has provider details')),detail);
  assert.equal(await find(item,async () => [...hits,{...hits[0],slug:'other'}]),null);
  assert.equal(await find(item,async kind => kind === 'search' ? hits : {...detail,slug:'other'}),null);
  assert.equal(await find({...item,type:3},() => assert.fail('Ordinary series should not use AnimeOn')),null);
  assert.equal(Object.hasOwn(item,'_ao'),false);
});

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
    favs:[{id:'tmdb:17',at:now-3,poster:'tmdbimg://image/t/p/w342/saved.jpg'}],
    history:[{id:'tmdb:17',ts:now-3},{id:'tmdb:tv:17',ts:now-4,poster:'/unchanged'}],
    progress:{'tmdb:17':{t:35,d:400,ts:now-3}},
    seen:{}, extra:{}, gone:{}, secrets:{}
  };
  const ctx = vm.createContext({ S, window:{}, save(){} });
  vm.runInContext(backupSource + '\nthis.importMedia = mergeBackup;',ctx);
  assert.equal(S.history[0].id,'tmdb:movie:17');
  assert.equal(S.favs[0].poster,'https://image.tmdb.org/t/p/w342/saved.jpg');
  ctx.importMedia({app:'Luma',data:{
    favs:[{id:'tmdb:movie:17',at:now-1}],
    history:[{id:'tmdb:17',ts:now-1,source:'vk',vkId:'1_2',poster:'tmdbimg://image/t/p/w342/imported.jpg'}],
    progress:{'vk~1_2~tmdb:17':{t:67,d:400,ts:now-1}},
    sourceHistory:{'vk~1_2~tmdb:17':{id:'tmdb:17',ts:now-1}},
    gone:{'f:tmdb:17':now}
  }});
  assert.equal(S.favs.length,0);
  assert.deepEqual(Array.from(S.history, item => item.id),['tmdb:movie:17','tmdb:tv:17']);
  assert.equal(S.history[0].vkId,'1_2');
  assert.equal(S.history[0].poster,'https://image.tmdb.org/t/p/w342/imported.jpg');
  assert.equal(S.history[1].poster,'/unchanged');
  assert.equal(S.progress['tmdb:movie:17'].t,35);
  assert.equal(S.progress['vk~1_2~tmdb:movie:17'].t,67);
  assert.equal(S.extra.sourceHistory['vk~1_2~tmdb:movie:17'].id,'tmdb:movie:17');
});

test('legacy details prefer only a verified title-and-year poster and retain the source on load failure', async () => {
  const current = {id:270572,name:'Повелитель мух',original_name:'Lord of the Flies',first_air_date:'2026-02-08',poster_path:'/series-poster.jpg'};
  const legacy = {id:88459,name:current.name,origin_name:current.original_name,type:3,year:2026};
  const images = [];
  const context = vm.createContext({
    TV_TYPES:[3,4,5,7], nrm:value=>String(value||'').toLowerCase(),
    tmdb:async url=>url.startsWith('/search/') ? {results:[current]} : context.detail,
    detail:current, legacy, TMI:(file,size)=>size+file,
    preImg:async url=>{images.push(url);return images.length===1?'':url;},
  });
  const details = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/details.js'),'utf8');
  const prepare = details.match(/^function loadExactTitlePoster\([\s\S]*?^}/m)[0];
  vm.runInContext(['tmdbSelectMatch','tmFindRaw','tmdbArt'].map(declaration).join('\n') + '\n' + prepare,context);
  context.art = await vm.runInContext('tmFindRaw(legacy)',context);
  assert.equal(context.art.exactTitlePoster,'/series-poster.jpg');
  assert.equal(await vm.runInContext('loadExactTitlePoster(art)',context),'');
  assert.equal(await vm.runInContext('loadExactTitlePoster(art)',context),'w500/series-poster.jpg');
  assert.equal(await vm.runInContext('loadExactTitlePoster(art)',context),'w500/series-poster.jpg');
  assert.deepEqual(images,['w500/series-poster.jpg','w500/series-poster.jpg']);
  for (const altered of [{id:3},{first_air_date:'2025-02-08'},{name:'Another Show',original_name:'Different Title'}]) {
    context.detail = {...current,...altered};
    const art = await vm.runInContext('tmFindRaw(legacy)',context);
    assert.equal(art.exactTitlePoster,undefined);
  }
});

test('long-OK history removal keeps saved positions and rejects a stale synced history entry', () => {
  const now = Date.now(), id = 'tmdb:tv:17';
  const history = {id,ts:now}, progress = {
    [`${id}:1:2`]:{t:35,d:400,ts:now + 5000},
    [`vk~1_2~${id}:1:2`]:{t:67,d:400,ts:now + 10000},
    [`rutube~video~${id}:1:2`]:{t:76,d:400,ts:now + 15000},
    'tmdb:tv:171:1:2':{t:80,d:400,ts:now + 35000}
  };
  const S = {favs:[],history:[history,{id:22,ts:now}],progress,seen:{},extra:{},gone:{},secrets:{}};
  const actions = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/actions.js'),'utf8');
  const remove = actions.match(/^function historyMenuRemove\([\s\S]*?^}/m)[0];
  const goneMark = source.slice(source.indexOf('const goneMark ='),source.indexOf('const isFav ='));
  const ctx = vm.createContext({ S, window:{}, payload:{app:'Luma',data:{history:[history],progress}}, save(){} });
  vm.runInContext(backupSource + '\n' + goneMark + remove,ctx);
  assert.equal(vm.runInContext(`historyMenuRemove('${id}')`,ctx),true);
  assert.deepEqual(Array.from(S.history,item=>item.id),[22]);
  assert.equal(S.gone['h:' + id],now + 15001);
  assert.deepEqual({...S.progress},progress);
  vm.runInContext('mergeBackup(payload)',ctx);
  assert.deepEqual(Array.from(S.history,item=>item.id),[22]);
  assert.deepEqual({...S.progress},progress);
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
